import React from 'react';
import { AlertTriangle, CalendarClock, Trash2 } from 'lucide-react';
import type { ChargingSchedule } from '@smart-switch/shared-types';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ACTION_LABELS: Record<string, string> = {
  CHARGE_WINDOW: 'Charge Window',
  START_ONLY: 'Start Only',
  STOP_ONLY: 'Hold OFF Window',
};

export const ScheduleCard: React.FC<{
  schedule: ChargingSchedule;
  onToggle: (schedule: ChargingSchedule) => void;
  onDelete: (schedule: ChargingSchedule) => void;
}> = ({ schedule, onToggle, onDelete }) => {
  const hasConflict = Boolean(schedule.conflictsWithIds && schedule.conflictsWithIds.length > 0);
  const actionLabel = ACTION_LABELS[schedule.scheduleAction ?? 'CHARGE_WINDOW'] ?? 'Charge Window';

  return (
    <div className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center' }}>
      <div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <CalendarClock size={16} color="var(--accent)" />
          <strong>{schedule.label || 'Charging Window'}</strong>
          <span className={`badge ${schedule.enabled ? 'badge-success' : 'badge-neutral'}`}>
            {schedule.enabled ? 'Enabled' : 'Paused'}
          </span>
          <span className="badge badge-neutral">{actionLabel}</span>
          {typeof schedule.priority === 'number' && (
            <span className="badge badge-neutral">Priority {schedule.priority}</span>
          )}
          {hasConflict && (
            <span className="badge badge-warning" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <AlertTriangle size={12} /> Overlap Conflict
            </span>
          )}
        </div>
        <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
          {schedule.startTimeLocal} — {schedule.endTimeLocal} ({schedule.timezone})
          {schedule.startTimeLocal > schedule.endTimeLocal ? ' • Overnight' : ''}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
          {schedule.isOneTime && schedule.scheduledDate
            ? `One-time on ${schedule.scheduledDate}`
            : `Days: ${schedule.daysOfWeek.map((d) => DAY_LABELS[d] ?? d).join(', ')} • ${schedule.repeatWeekly ? 'Repeats weekly' : 'Single occurrence'}`}
        </div>
        {(schedule.nextRunAt || schedule.lastExecutedAt || schedule.lastMissedAt) && (
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>
            {schedule.nextRunAt ? `Next run: ${new Date(schedule.nextRunAt).toLocaleString()}` : ''}
            {schedule.lastExecutedAt
              ? `${schedule.nextRunAt ? ' • ' : ''}Last ran: ${new Date(schedule.lastExecutedAt).toLocaleString()}`
              : ''}
            {schedule.lastMissedAt
              ? ` • Missed window noticed: ${new Date(schedule.lastMissedAt).toLocaleString()}`
              : ''}
          </div>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => onToggle(schedule)}
        >
          {schedule.enabled ? 'Disable' : 'Enable'}
        </button>
        <button
          type="button"
          aria-label={`Delete schedule ${schedule.label}`}
          className="btn btn-ghost btn-sm"
          onClick={() => onDelete(schedule)}
        >
          <Trash2 size={16} color="var(--danger)" />
        </button>
      </div>
    </div>
  );
};
