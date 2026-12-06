/**
 * Detects PostgreSQL and PostgREST schema-mismatch errors caused when code
 * references columns or tables from newer additive migrations that have not yet
 * been applied to the active database instance.
 */
export function isSchemaMismatchError(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  if (
    error.code === '42703' ||
    error.code === '42P01' ||
    error.code === 'PGRST204' ||
    error.code === 'PGRST205'
  ) {
    return true;
  }
  return /column|relation|schema cache|does not exist/i.test(error.message ?? '');
}

export const BASE_CHARGING_SESSION_COLUMNS =
  'id, device_id, started_at, stopped_at, duration_seconds, starting_battery_percentage, ending_battery_percentage, trigger_mode, stop_reason, session_status';
