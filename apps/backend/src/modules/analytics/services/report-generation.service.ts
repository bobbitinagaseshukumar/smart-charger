import { ApiError } from '../../../utils/ApiError.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';

const MAX_EXPORT_ROWS = 2000;

function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvDocument(headers: string[], rows: unknown[][]): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

/**
 * Generates RLS-scoped charging history and fault history exports in CSV or JSON.
 * Clearly labels timestamps, timezone, units, and estimated vs measured values.
 */
export const reportGenerationService = {
  async exportChargingHistory(
    auth: AuthenticatedUserContext,
    query: {
      deviceId?: string;
      from?: string;
      to?: string;
      timezone?: string;
      format?: 'csv' | 'json';
      limit?: number;
    }
  ) {
    const limit = Math.max(1, Math.min(MAX_EXPORT_ROWS, Number(query.limit ?? 500)));
    let q = auth.supabase
      .from('charging_sessions')
      .select(
        'id, device_id, started_at, stopped_at, duration_seconds, starting_battery_percentage, ending_battery_percentage, trigger_mode, automation_mode, stop_reason, session_status, actual_controller_state, telemetry_source, estimated_energy_wh'
      )
      .eq('owner_id', auth.userId)
      .order('started_at', { ascending: false })
      .limit(limit);

    if (query.deviceId) q = q.eq('device_id', query.deviceId);
    if (query.from) q = q.gte('started_at', query.from);
    if (query.to) q = q.lte('started_at', query.to);

    const { data, error } = await q;
    if (error) {
      throw new ApiError(500, 'REPORT_EXPORT_FAILED', 'Unable to query charging sessions for export.');
    }

    const generatedAt = new Date().toISOString();
    const timezone = query.timezone || 'UTC';
    const rows = data ?? [];

    if (query.format === 'csv') {
      const headers = [
        'Session ID',
        'Device ID',
        'Started At (UTC)',
        'Stopped At (UTC)',
        'Duration (seconds)',
        'Start SoC (%)',
        'End SoC (%)',
        'Trigger Mode',
        'Automation Mode',
        'Stop Reason',
        'Status',
        'Controller State',
        'Telemetry Source',
        'Estimated Output Energy (Wh - Estimated)',
      ];
      const csvRows = rows.map((r) => [
        r.id,
        r.device_id,
        r.started_at,
        r.stopped_at,
        r.duration_seconds,
        r.starting_battery_percentage,
        r.ending_battery_percentage,
        r.trigger_mode,
        r.automation_mode,
        r.stop_reason,
        r.session_status,
        r.actual_controller_state,
        r.telemetry_source,
        r.estimated_energy_wh,
      ]);

      return {
        format: 'csv' as const,
        filename: `smart-switch-charging-history-${generatedAt.slice(0, 10)}.csv`,
        contentType: 'text/csv; charset=utf-8',
        body: buildCsvDocument(headers, csvRows),
        meta: { generatedAt, timezone, rowCount: rows.length },
      };
    }

    return {
      format: 'json' as const,
      meta: {
        reportType: 'charging_history',
        generatedAt,
        timezone,
        dateRange: { from: query.from ?? null, to: query.to ?? null },
        units: { duration: 'seconds', battery: 'percent', energy: 'Wh (estimated)' },
        rowCount: rows.length,
        cappedAt: limit,
        disclaimer:
          'Estimated output energy uses measured controller V*I telemetry when present and does not equal stored chemical battery energy.',
      },
      items: rows,
    };
  },

  async exportFaultHistory(
    auth: AuthenticatedUserContext,
    query: {
      deviceId?: string;
      from?: string;
      to?: string;
      timezone?: string;
      format?: 'csv' | 'json';
      limit?: number;
    }
  ) {
    const limit = Math.max(1, Math.min(MAX_EXPORT_ROWS, Number(query.limit ?? 500)));
    let q = auth.supabase
      .from('device_faults')
      .select(
        'id, device_id, fault_code, category, severity, source, description, charging_disabled, safety_lock_activated, status, detected_at, recovered_at'
      )
      .eq('owner_id', auth.userId)
      .order('detected_at', { ascending: false })
      .limit(limit);

    if (query.deviceId) q = q.eq('device_id', query.deviceId);
    if (query.from) q = q.gte('detected_at', query.from);
    if (query.to) q = q.lte('detected_at', query.to);

    const { data, error } = await q;
    if (error) {
      throw new ApiError(500, 'REPORT_EXPORT_FAILED', 'Unable to query fault records for export.');
    }

    const generatedAt = new Date().toISOString();
    const timezone = query.timezone || 'UTC';
    const rows = data ?? [];

    if (query.format === 'csv') {
      const headers = [
        'Fault ID',
        'Device ID',
        'Fault Code',
        'Category',
        'Severity',
        'Source',
        'Description',
        'Charging Disabled',
        'Safety Lock Activated',
        'Status',
        'Detected At (UTC)',
        'Recovered At (UTC)',
      ];
      const csvRows = rows.map((r) => [
        r.id,
        r.device_id,
        r.fault_code,
        r.category,
        r.severity,
        r.source,
        r.description,
        r.charging_disabled,
        r.safety_lock_activated,
        r.status,
        r.detected_at,
        r.recovered_at,
      ]);

      return {
        format: 'csv' as const,
        filename: `smart-switch-fault-history-${generatedAt.slice(0, 10)}.csv`,
        contentType: 'text/csv; charset=utf-8',
        body: buildCsvDocument(headers, csvRows),
        meta: { generatedAt, timezone, rowCount: rows.length },
      };
    }

    return {
      format: 'json' as const,
      meta: {
        reportType: 'fault_history',
        generatedAt,
        timezone,
        dateRange: { from: query.from ?? null, to: query.to ?? null },
        rowCount: rows.length,
        cappedAt: limit,
      },
      items: rows,
    };
  },
};
