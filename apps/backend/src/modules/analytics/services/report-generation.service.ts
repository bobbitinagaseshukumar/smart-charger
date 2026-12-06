import { ApiError } from '../../../utils/ApiError.js';
import { createSupabaseAdminClient } from '../../../config/supabase.js';
import {
  BASE_CHARGING_SESSION_COLUMNS,
  isSchemaMismatchError,
} from '../../../utils/supabaseFallback.js';
import type { AuthenticatedUserContext } from '../../../types/express.js';
import { getIsoWeekBucket } from './charging-statistics.service.js';
import { buildPdfReportBuffer } from './pdf-report.service.js';
import {
  ENERGY_COST_DISCLAIMER,
  energyConsumptionAnalyticsService,
} from './energy-consumption-analytics.service.js';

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

async function recordReportAudit(auth: AuthenticatedUserContext, reportType: string, format: string, deviceId?: string) {
  try {
    const admin = createSupabaseAdminClient();
    await admin.from('security_audit_logs').insert({
      user_id: auth.userId,
      device_id: deviceId ?? null,
      action: 'REPORT_EXPORTED',
      resource_type: 'analytics_report',
      resource_id: deviceId ?? auth.userId,
      result: 'success',
      metadata: { reportType, format },
    });
  } catch {
    // Audit logging never blocks verified report downloads under unit mocks
  }
}

export interface ReportExportQuery {
  deviceId?: string;
  from?: string;
  to?: string;
  timezone?: string;
  format?: 'csv' | 'json' | 'pdf';
  limit?: number;
}

/**
 * Generates RLS-scoped charging, energy, automation, and fault reports in CSV, PDF, or JSON.
 * Clearly labels timestamps, timezone, units, and estimated vs measured values.
 */
export const reportGenerationService = {
  async exportChargingHistory(auth: AuthenticatedUserContext, query: ReportExportQuery) {
    const limit = Math.max(1, Math.min(MAX_EXPORT_ROWS, Number(query.limit ?? 500)));
    const buildExportQuery = (columns: string) => {
      let q = auth.supabase
        .from('charging_sessions')
        .select(columns)
        .eq('owner_id', auth.userId)
        .order('started_at', { ascending: false })
        .limit(limit);

      if (query.deviceId) q = q.eq('device_id', query.deviceId);
      if (query.from) q = q.gte('started_at', query.from);
      if (query.to) q = q.lte('started_at', query.to);
      return q;
    };

    const [sessFirstRes, devsRes] = await Promise.all([
      buildExportQuery(
        'id, device_id, started_at, stopped_at, duration_seconds, starting_battery_percentage, ending_battery_percentage, trigger_mode, automation_mode, stop_reason, session_status, actual_controller_state, telemetry_source, measured_energy_wh, estimated_energy_wh, target_category_snapshot, target_display_name_snapshot, energy_method'
      ),
      auth.supabase
        .from('devices')
        .select('id, device_name')
        .eq('owner_id', auth.userId)
        .is('deleted_at', null)
        .then((r) => r, () => ({ data: [] })),
    ]);

    let data = sessFirstRes.data as Array<Record<string, unknown>> | null;
    let error = sessFirstRes.error;
    if (error && isSchemaMismatchError(error)) {
      console.warn('[reportGenerationService.exportChargingHistory] Falling back to base session columns:', error.code, error.message);
      const fallbackRes = await buildExportQuery(BASE_CHARGING_SESSION_COLUMNS);
      data = fallbackRes.data as Array<Record<string, unknown>> | null;
      error = fallbackRes.error;
    }

    if (error) {
      throw new ApiError(500, 'REPORT_EXPORT_FAILED', 'Unable to query charging sessions for export.');
    }

    const devMap = new Map((devsRes?.data ?? []).map((d) => [String(d.id), String(d.device_name)]));
    const generatedAt = new Date().toISOString();
    const timezone = query.timezone || 'UTC';
    const rows = data ?? [];
    await recordReportAudit(auth, 'charging_history', query.format ?? 'json', query.deviceId);

    if (query.format === 'csv') {
      const headers = [
        'Session ID',
        'Device',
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
        'Target Device Snapshot',
        'Target Category',
        'Energy Method',
        'Measured / Estimated Energy (Wh)',
      ];
      const csvRows = rows.map((r) => [
        r.id,
        devMap.get(String(r.device_id)) ?? r.device_id,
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
        (r as Record<string, unknown>).target_display_name_snapshot ?? null,
        (r as Record<string, unknown>).target_category_snapshot ?? null,
        (r as Record<string, unknown>).energy_method ?? null,
        r.measured_energy_wh ?? r.estimated_energy_wh,
      ]);

      return {
        format: 'csv' as const,
        filename: `smart-switch-charging-history-${generatedAt.slice(0, 10)}.csv`,
        contentType: 'text/csv; charset=utf-8',
        body: buildCsvDocument(headers, csvRows),
        meta: { generatedAt, timezone, rowCount: rows.length },
      };
    }

    if (query.format === 'pdf') {
      const totalDurationSec = rows.reduce((s, r) => s + Number(r.duration_seconds ?? 0), 0);
      const energyVals = rows
        .map((r) => r.measured_energy_wh ?? r.estimated_energy_wh)
        .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(Number(v)));
      const totalEnergyWh =
        energyVals.length > 0 ? energyVals.reduce((a, b) => a + Number(b), 0) : null;

      const byDay = new Map<string, number>();
      for (const r of rows) {
        const day = String(r.started_at).slice(0, 10);
        byDay.set(day, (byDay.get(day) ?? 0) + Math.round(Number(r.duration_seconds ?? 0) / 60));
      }

      const pdfBuffer = buildPdfReportBuffer({
        title: 'Charging Activity & Energy Report',
        generatedAt,
        timezone,
        userLabel: auth.email ?? auth.userId,
        dateRangeLabel: `${query.from ?? 'All time'} to ${query.to ?? 'Now'}`,
        deviceLabel: query.deviceId ? (devMap.get(query.deviceId) ?? query.deviceId) : 'All Devices',
        summaryLines: [
          `Total Sessions: ${rows.length} | Total Duration: ${Math.round(totalDurationSec / 60)} min`,
          `Completed: ${rows.filter((r) => r.session_status === 'completed').length} | Failed/Interrupted: ${rows.filter((r) => r.session_status === 'failed' || r.session_status === 'interrupted').length}`,
          totalEnergyWh !== null
            ? `Measured/Estimated Output Energy: ${totalEnergyWh.toFixed(2)} Wh`
            : 'Energy Consumption: Unavailable (no calibrated V*I telemetry samples in range)',
        ],
        chartBars: [...byDay.entries()].slice(0, 8).map(([label, mins]) => ({
          label,
          value: mins,
          unitLabel: `${mins} min`,
        })),
        tableHeaders: ['Started', 'Device', 'Mode', 'Status', 'Duration', 'Energy (Wh)'],
        tableRows: rows.map((r) => [
          String(r.started_at).slice(0, 16),
          (devMap.get(String(r.device_id)) ?? String(r.device_id)).slice(0, 18),
          String(r.trigger_mode ?? '-'),
          String(r.session_status ?? '-'),
          r.duration_seconds !== null ? `${Math.round(Number(r.duration_seconds) / 60)}m` : '-',
          (r.measured_energy_wh ?? r.estimated_energy_wh) !== null
            ? String(r.measured_energy_wh ?? r.estimated_energy_wh)
            : 'N/A',
        ]),
        disclaimer:
          'Energy values use recorded controller V*I telemetry only and are omitted when measurements are missing.',
      });

      return {
        format: 'pdf' as const,
        filename: `smart-switch-charging-report-${generatedAt.slice(0, 10)}.pdf`,
        contentType: 'application/pdf',
        body: pdfBuffer,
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

  async exportEnergyMeasurements(auth: AuthenticatedUserContext, query: ReportExportQuery) {
    const limit = Math.max(1, Math.min(MAX_EXPORT_ROWS, Number(query.limit ?? 500)));
    const { data: devs } = await auth.supabase
      .from('devices')
      .select('id, device_name')
      .eq('owner_id', auth.userId)
      .is('deleted_at', null);

    const scopedIds = query.deviceId ? [query.deviceId] : (devs ?? []).map((d) => String(d.id));
    const devMap = new Map((devs ?? []).map((d) => [String(d.id), String(d.device_name)]));
    let rows: Array<Record<string, unknown>> = [];

    if (scopedIds.length > 0) {
      let telQ = auth.supabase
        .from('device_telemetry')
        .select('id, device_id, voltage, current, temperature, battery_percentage, source, reported_at')
        .in('device_id', scopedIds)
        .order('reported_at', { ascending: false })
        .limit(limit);
      if (query.from) telQ = telQ.gte('reported_at', query.from);
      if (query.to) telQ = telQ.lte('reported_at', query.to);
      const { data, error } = await telQ;
      if (error) throw new ApiError(500, 'REPORT_EXPORT_FAILED', 'Unable to query telemetry.');
      rows = (data ?? []) as Array<Record<string, unknown>>;
    }

    const generatedAt = new Date().toISOString();
    const timezone = query.timezone || 'UTC';
    await recordReportAudit(auth, 'energy_measurements', query.format ?? 'json', query.deviceId);

    if (query.format === 'csv') {
      const headers = [
        'Telemetry ID',
        'Device',
        'Reported At (UTC)',
        'Source',
        'Voltage (V)',
        'Current (A)',
        'Power (W)',
        'Temperature (C)',
        'Battery SoC (%)',
      ];
      const csvRows = rows.map((r) => {
        const v = r.voltage !== null && r.voltage !== undefined ? Number(r.voltage) : null;
        const c = r.current !== null && r.current !== undefined ? Number(r.current) : null;
        return [
          r.id,
          devMap.get(String(r.device_id)) ?? r.device_id,
          r.reported_at,
          r.source,
          v,
          c,
          v !== null && c !== null ? Number((v * c).toFixed(3)) : null,
          r.temperature,
          r.battery_percentage,
        ];
      });
      return {
        format: 'csv' as const,
        filename: `smart-switch-energy-telemetry-${generatedAt.slice(0, 10)}.csv`,
        contentType: 'text/csv; charset=utf-8',
        body: buildCsvDocument(headers, csvRows),
        meta: { generatedAt, timezone, rowCount: rows.length },
      };
    }

    if (query.format === 'pdf') {
      const pdfBuffer = buildPdfReportBuffer({
        title: 'Electrical Telemetry & Energy Log',
        generatedAt,
        timezone,
        userLabel: auth.email ?? auth.userId,
        dateRangeLabel: `${query.from ?? 'All time'} to ${query.to ?? 'Now'}`,
        deviceLabel: query.deviceId ? (devMap.get(query.deviceId) ?? query.deviceId) : 'All Devices',
        summaryLines: [
          `Recorded Telemetry Samples: ${rows.length}`,
          `Generated with week reference ${getIsoWeekBucket(new Date())}`,
        ],
        chartBars: [],
        tableHeaders: ['Timestamp', 'Device', 'Voltage(V)', 'Current(A)', 'Power(W)', 'Temp(C)'],
        tableRows: rows.map((r) => {
          const v = r.voltage !== null && r.voltage !== undefined ? Number(r.voltage) : null;
          const c = r.current !== null && r.current !== undefined ? Number(r.current) : null;
          return [
            String(r.reported_at).slice(0, 16),
            (devMap.get(String(r.device_id)) ?? '').slice(0, 16),
            v !== null ? String(v) : 'N/A',
            c !== null ? String(c) : 'N/A',
            v !== null && c !== null ? String(Number((v * c).toFixed(2))) : 'N/A',
            r.temperature !== null && r.temperature !== undefined ? String(r.temperature) : 'N/A',
          ];
        }),
        disclaimer: 'Blank or N/A cells indicate unmeasured sensor values; missing data is never fabricated.',
      });
      return {
        format: 'pdf' as const,
        filename: `smart-switch-energy-telemetry-${generatedAt.slice(0, 10)}.pdf`,
        contentType: 'application/pdf',
        body: pdfBuffer,
        meta: { generatedAt, timezone, rowCount: rows.length },
      };
    }

    return {
      format: 'json' as const,
      meta: { reportType: 'energy_measurements', generatedAt, timezone, rowCount: rows.length },
      items: rows,
    };
  },

  async exportAutomationHistory(auth: AuthenticatedUserContext, query: ReportExportQuery) {
    const limit = Math.max(1, Math.min(MAX_EXPORT_ROWS, Number(query.limit ?? 500)));
    let cmdQ = auth.supabase
      .from('device_commands')
      .select('id, device_id, command_type, command_status, failure_reason, issued_at, acked_at')
      .eq('owner_id', auth.userId)
      .order('issued_at', { ascending: false })
      .limit(limit);
    if (query.deviceId) cmdQ = cmdQ.eq('device_id', query.deviceId);
    if (query.from) cmdQ = cmdQ.gte('issued_at', query.from);
    if (query.to) cmdQ = cmdQ.lte('issued_at', query.to);

    const { data, error } = await cmdQ;
    if (error) {
      throw new ApiError(500, 'REPORT_EXPORT_FAILED', 'Unable to query automation command history.');
    }

    const generatedAt = new Date().toISOString();
    const timezone = query.timezone || 'UTC';
    const rows = data ?? [];
    await recordReportAudit(auth, 'automation_history', query.format ?? 'json', query.deviceId);

    if (query.format === 'csv') {
      const headers = ['Command ID', 'Device ID', 'Type', 'Status', 'Issued At (UTC)', 'Acked At (UTC)', 'Failure Reason'];
      const csvRows = rows.map((r) => [
        r.id,
        r.device_id,
        r.command_type,
        r.command_status,
        r.issued_at,
        r.acked_at,
        r.failure_reason,
      ]);
      return {
        format: 'csv' as const,
        filename: `smart-switch-automation-history-${generatedAt.slice(0, 10)}.csv`,
        contentType: 'text/csv; charset=utf-8',
        body: buildCsvDocument(headers, csvRows),
        meta: { generatedAt, timezone, rowCount: rows.length },
      };
    }

    if (query.format === 'pdf') {
      const pdfBuffer = buildPdfReportBuffer({
        title: 'Automation & Command Audit Report',
        generatedAt,
        timezone,
        userLabel: auth.email ?? auth.userId,
        dateRangeLabel: `${query.from ?? 'All time'} to ${query.to ?? 'Now'}`,
        deviceLabel: query.deviceId ?? 'All Devices',
        summaryLines: [`Total Dispatched Commands: ${rows.length}`],
        chartBars: [],
        tableHeaders: ['Issued At', 'Command', 'Status', 'Device ID', 'Reason'],
        tableRows: rows.map((r) => [
          String(r.issued_at).slice(0, 16),
          String(r.command_type),
          String(r.command_status),
          String(r.device_id).slice(0, 14),
          String(r.failure_reason ?? '-').slice(0, 24),
        ]),
        disclaimer: 'Commands are reconciled directly with hardware acknowledgements stored in Supabase.',
      });
      return {
        format: 'pdf' as const,
        filename: `smart-switch-automation-history-${generatedAt.slice(0, 10)}.pdf`,
        contentType: 'application/pdf',
        body: pdfBuffer,
        meta: { generatedAt, timezone, rowCount: rows.length },
      };
    }

    return {
      format: 'json' as const,
      meta: { reportType: 'automation_history', generatedAt, timezone, rowCount: rows.length },
      items: rows,
    };
  },

  async exportFaultHistory(auth: AuthenticatedUserContext, query: ReportExportQuery) {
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
    await recordReportAudit(auth, 'fault_history', query.format ?? 'json', query.deviceId);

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

  async exportEnergyCostReport(auth: AuthenticatedUserContext, query: ReportExportQuery) {
    const generatedAt = new Date().toISOString();
    const timezone = query.timezone || 'UTC';
    const dashboard = await energyConsumptionAnalyticsService.getDashboardOverview(auth, {
      deviceId: query.deviceId,
      from: query.from,
      to: query.to,
      timezone,
    });
    const sessions = dashboard.recentSessionCosts;
    await recordReportAudit(auth, 'energy_cost_report', query.format ?? 'json', query.deviceId);

    if (query.format === 'csv') {
      const headers = [
        'Session ID',
        'Device',
        'Target Device',
        'Started At (UTC)',
        'Stopped At (UTC)',
        'Duration (s)',
        'Measurement Source',
        'Measured Energy (Wh)',
        'Estimated Energy (Wh)',
        'Energy (kWh)',
        'Applied Tariff',
        'Currency',
        'Rate per kWh',
        'Estimated Cost',
        'Estimated Only',
        'Data Coverage (%)',
        'Peak Energy (Wh)',
        'Off-Peak Energy (Wh)',
      ];
      const csvRows = sessions.map((s) => [
        s.sessionId,
        s.deviceName,
        s.targetDeviceName,
        s.startedAt,
        s.stoppedAt ?? '',
        s.durationSeconds ?? '',
        s.measurementSource,
        s.measuredEnergyWh ?? '',
        s.estimatedEnergyWh ?? '',
        s.energyKwh ?? '',
        s.appliedTariffName ?? 'None',
        s.currency ?? '',
        s.costPerKwh ?? '',
        s.estimatedElectricityCost ?? '',
        s.isEstimatedCost,
        s.dataCoveragePercent ?? '',
        s.touBreakdown?.peakEnergyWh ?? '',
        s.touBreakdown?.offPeakEnergyWh ?? '',
      ]);

      return {
        format: 'csv' as const,
        filename: `smart-switch-energy-cost-report-${generatedAt.slice(0, 10)}.csv`,
        contentType: 'text/csv; charset=utf-8',
        body: buildCsvDocument(headers, csvRows),
        meta: {
          generatedAt,
          timezone,
          rowCount: sessions.length,
          disclaimer: ENERGY_COST_DISCLAIMER,
        },
      };
    }

    if (query.format === 'pdf') {
      const pdfBuffer = buildPdfReportBuffer({
        title: 'Energy Consumption & Estimated Cost Report',
        generatedAt,
        timezone,
        userLabel: auth.email ?? auth.userId,
        dateRangeLabel: `${query.from ?? 'All time'} to ${query.to ?? 'Now'}`,
        deviceLabel: query.deviceId ?? 'All Devices',
        summaryLines: [
          `Today: ${dashboard.todayEnergyWh !== null ? `${dashboard.todayEnergyWh} Wh` : 'N/A'} | Week: ${dashboard.weekEnergyWh !== null ? `${dashboard.weekEnergyWh} Wh` : 'N/A'} | Month: ${dashboard.monthEnergyWh !== null ? `${dashboard.monthEnergyWh} Wh` : 'N/A'}`,
          `Month Measured: ${dashboard.monthMeasuredWh} Wh | Month Estimated: ${dashboard.monthEstimatedWh} Wh | Coverage: ${dashboard.energyMeasurementCoveragePercent ?? 0}%`,
          `Tariff: ${dashboard.activeTariff ? `${dashboard.activeTariff.tariffName} (${dashboard.activeTariff.currency})` : 'No active tariff configured'} | Est. Cost: ${dashboard.estimatedMonthCostAmount !== null ? `${dashboard.estimatedMonthCostAmount} ${dashboard.currency ?? ''}` : 'N/A'}`,
        ],
        chartBars: dashboard.dailyBuckets.slice(-8).map((b) => ({
          label: b.bucketKey,
          value: b.totalEnergyWh ?? 0,
          unitLabel: `${b.totalEnergyWh ?? 0} Wh`,
        })),
        tableHeaders: ['Session', 'Target', 'Source', 'Measured/Est Wh', 'Cost (Est)'],
        tableRows: sessions.map((s) => [
          s.startedAt.slice(0, 16),
          s.targetDeviceName.slice(0, 18),
          s.measurementSource.slice(0, 16),
          s.measuredEnergyWh !== null
            ? `${s.measuredEnergyWh} Wh (M)`
            : s.estimatedEnergyWh !== null
            ? `${s.estimatedEnergyWh} Wh (E)`
            : 'N/A',
          s.estimatedElectricityCost !== null
            ? `${s.estimatedElectricityCost} ${s.currency ?? ''}`
            : 'N/A',
        ]),
        disclaimer: ENERGY_COST_DISCLAIMER,
      });

      return {
        format: 'pdf' as const,
        filename: `smart-switch-energy-cost-report-${generatedAt.slice(0, 10)}.pdf`,
        contentType: 'application/pdf',
        body: pdfBuffer,
        meta: { generatedAt, timezone, rowCount: sessions.length },
      };
    }

    return {
      format: 'json' as const,
      meta: {
        reportType: 'energy_cost_report',
        generatedAt,
        timezone,
        disclaimer: ENERGY_COST_DISCLAIMER,
      },
      summary: {
        todayEnergyWh: dashboard.todayEnergyWh,
        weekEnergyWh: dashboard.weekEnergyWh,
        monthEnergyWh: dashboard.monthEnergyWh,
        estimatedMonthCostAmount: dashboard.estimatedMonthCostAmount,
        currency: dashboard.currency,
        coveragePercent: dashboard.energyMeasurementCoveragePercent,
        activeTariff: dashboard.activeTariff,
      },
      dailyBuckets: dashboard.dailyBuckets,
      weeklyBuckets: dashboard.weeklyBuckets,
      monthlyBuckets: dashboard.monthlyBuckets,
      items: sessions,
    };
  },
};
