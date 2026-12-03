export interface TrackedJobStatus {
  name: string;
  intervalSeconds: number;
  lastRunAt: string | null;
  lastOutcome: 'ok' | 'error' | 'not_started_in_process';
  lastError: string | null;
}

const jobRegistry = new Map<string, TrackedJobStatus>([
  [
    'heartbeat_sweep',
    {
      name: 'Device Heartbeat Offline Sweep',
      intervalSeconds: 30,
      lastRunAt: null,
      lastOutcome: 'not_started_in_process',
      lastError: null,
    },
  ],
  [
    'duration_expiry_sweep',
    {
      name: 'Timer Duration Expiry Sweep',
      intervalSeconds: 30,
      lastRunAt: null,
      lastOutcome: 'not_started_in_process',
      lastError: null,
    },
  ],
]);

export function recordBackgroundJobOutcome(
  jobKey: 'heartbeat_sweep' | 'duration_expiry_sweep',
  outcome: 'ok' | 'error',
  errorMessage?: string | null
) {
  const existing = jobRegistry.get(jobKey);
  if (!existing) return;
  jobRegistry.set(jobKey, {
    ...existing,
    lastRunAt: new Date().toISOString(),
    lastOutcome: outcome,
    lastError: outcome === 'error' ? (errorMessage ?? 'Job execution failed') : null,
  });
}

export function getBackgroundJobSnapshots(): TrackedJobStatus[] {
  return Array.from(jobRegistry.values());
}
