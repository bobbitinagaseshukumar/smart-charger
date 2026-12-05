export interface TrackedJobStatus {
  name: string;
  intervalSeconds: number;
  lastRunAt: string | null;
  lastOutcome: 'ok' | 'error' | 'not_started_in_process';
  lastError: string | null;
}

export type TrackedJobKey =
  | 'heartbeat_sweep'
  | 'duration_expiry_sweep'
  | 'command_expiry_sweep'
  | 'schedule_sweep'
  | 'stale_telemetry_sweep'
  | 'automation_rule_sweep'
  | 'ota_stall_sweep';

const jobRegistry = new Map<TrackedJobKey, TrackedJobStatus>([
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
  [
    'schedule_sweep',
    {
      name: 'Charging Schedule Processor',
      intervalSeconds: 30,
      lastRunAt: null,
      lastOutcome: 'not_started_in_process',
      lastError: null,
    },
  ],
  [
    'stale_telemetry_sweep',
    {
      name: 'Stale Telemetry Safety Monitor',
      intervalSeconds: 60,
      lastRunAt: null,
      lastOutcome: 'not_started_in_process',
      lastError: null,
    },
  ],
  [
    'command_expiry_sweep',
    {
      name: 'Device Command Expiry Timeout Sweep',
      intervalSeconds: 30,
      lastRunAt: null,
      lastOutcome: 'not_started_in_process',
      lastError: null,
    },
  ],
  [
    'automation_rule_sweep',
    {
      name: 'Custom Automation Rule Execution Sweep',
      intervalSeconds: 30,
      lastRunAt: null,
      lastOutcome: 'not_started_in_process',
      lastError: null,
    },
  ],
  [
    'ota_stall_sweep',
    {
      name: 'Stale OTA Job Timeout Monitor',
      intervalSeconds: 60,
      lastRunAt: null,
      lastOutcome: 'not_started_in_process',
      lastError: null,
    },
  ],
]);

export function configureBackgroundJobInterval(
  jobKey: TrackedJobKey,
  intervalSeconds: number
) {
  const existing = jobRegistry.get(jobKey);
  if (!existing) return;
  jobRegistry.set(jobKey, { ...existing, intervalSeconds });
}

export function recordBackgroundJobOutcome(
  jobKey: TrackedJobKey,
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
