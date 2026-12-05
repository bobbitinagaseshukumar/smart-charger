import { logger } from '../config/logger.js';
import {
  configureBackgroundJobInterval,
  recordBackgroundJobOutcome,
  type TrackedJobKey,
} from './jobHealthTracker.js';

export interface ScheduledWorkerJob {
  key: TrackedJobKey;
  intervalSeconds: number;
  run: (nowMs: number) => Promise<void>;
}

/**
 * Single-timer, non-overlapping background job coordinator.
 * Ensures jobs start once, never overlap with previous in-flight runs,
 * isolate per-job errors, and clear cleanly on graceful shutdown.
 */
export class UnifiedWorkerScheduler {
  private readonly jobs: ScheduledWorkerJob[];
  private readonly shouldExecute: () => boolean;
  private readonly tickMs: number;
  private readonly inFlight = new Set<TrackedJobKey>();
  private readonly lastStartedMs = new Map<TrackedJobKey, number>();
  private timer: NodeJS.Timeout | null = null;
  private shuttingDown = false;

  constructor(options: {
    jobs: ScheduledWorkerJob[];
    shouldExecute?: () => boolean;
    tickMs?: number;
  }) {
    this.jobs = options.jobs.map((job) => ({
      ...job,
      intervalSeconds: Math.max(1, job.intervalSeconds),
    }));
    this.shouldExecute = options.shouldExecute ?? (() => true);
    this.tickMs = Math.max(100, options.tickMs ?? 5_000);
    for (const job of this.jobs) {
      configureBackgroundJobInterval(job.key, job.intervalSeconds);
    }
  }

  public isRunning(): boolean {
    return this.timer !== null && !this.shuttingDown;
  }

  public getInFlightJobs(): TrackedJobKey[] {
    return Array.from(this.inFlight);
  }

  public start(): void {
    if (this.timer) {
      logger.warn('Unified worker scheduler already started; ignoring duplicate start.');
      return;
    }
    this.shuttingDown = false;
    this.timer = setInterval(() => {
      void this.tickOnce();
    }, this.tickMs);
    this.timer.unref();
    logger.info(
      {
        tickMs: this.tickMs,
        jobs: this.jobs.map((j) => ({ key: j.key, intervalSeconds: j.intervalSeconds })),
      },
      'Unified background worker scheduler started.'
    );
  }

  public async tickOnce(nowMs = Date.now()): Promise<void> {
    if (this.shuttingDown || !this.shouldExecute()) return;

    const launches: Promise<void>[] = [];
    for (const job of this.jobs) {
      const lastMs = this.lastStartedMs.get(job.key) ?? 0;
      if (nowMs - lastMs < job.intervalSeconds * 1000) continue;

      if (this.inFlight.has(job.key)) {
        logger.warn(
          { jobKey: job.key },
          'Skipping background worker run because previous execution is still in progress.'
        );
        continue;
      }

      this.inFlight.add(job.key);
      this.lastStartedMs.set(job.key, nowMs);

      const execution = Promise.resolve()
        .then(() => job.run(nowMs))
        .then(() => {
          recordBackgroundJobOutcome(job.key, 'ok');
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : `${job.key}_error`;
          recordBackgroundJobOutcome(job.key, 'error', msg);
          logger.warn({ jobKey: job.key, err: msg }, 'Background worker run failed.');
        })
        .finally(() => {
          this.inFlight.delete(job.key);
        });

      launches.push(execution);
    }

    await Promise.all(launches);
  }

  public stop(): void {
    this.shuttingDown = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
      logger.info('Unified background worker scheduler stopped cleanly.');
    }
  }
}
