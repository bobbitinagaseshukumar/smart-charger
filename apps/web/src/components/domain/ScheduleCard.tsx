import React from 'react';
import { CalendarClock, Trash2 } from 'lucide-react';
import type { ChargingSchedule } from '@smart-switch/shared-types';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const ScheduleCard: React.FC<{
  schedule: ChargingSchedule;
  onToggle: (schedule: ChargingSchedule) => void;
  onDelete: (schedule: ChargingSchedule) => void;
}> = ({ schedule, onToggle, onDelete }) => {
  return (
    <div className="card" style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center' }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
          <CalendarClock size={16} color="var(--accent)" />
          <strong>{schedule.label || 'Charging Window'}</strong>
          <span className={`badge ${schedule.enabled ? 'badge-success' : 'badge-neutral'}`}>
            {schedule.enabled ? 'Enabled' : 'Paused'}
          </span>
        </div>
        <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
          {schedule.startTimeLocal} — {schedule.endTimeLocal} ({schedule.timezone})
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
          Days: {schedule.daysOfWeek.map((d) => DAY_LABELS[d] ?? d).join(', ')} •{' '}
          {schedule.repeatWeekly ? 'Repeats weekly' : 'One-time'}
        </div>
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
