import React from 'react';
import type { ChargingHistoryEntry } from '@smart-switch/shared-types';

export const HistoryItem: React.FC<{ entry: ChargingHistoryEntry }> = ({ entry }) => {
  const durationLabel =
    entry.durationSeconds !== null
      ? `${Math.floor(entry.durationSeconds / 60)}m ${entry.durationSeconds % 60}s`
      : '—';

  return (
    <tr>
      <td>{new Date(entry.startedAt).toLocaleString()}</td>
      <td>{entry.deviceName}</td>
      <td>
        <span className="badge badge-neutral">{entry.eventType}</span>
      </td>
      <td>{entry.triggerSource}</td>
      <td>{durationLabel}</td>
      <td>
        {entry.startPercent !== null ? `${entry.startPercent}%` : '—'} →{' '}
        {entry.stopPercent !== null ? `${entry.stopPercent}%` : '—'}
      </td>
    </tr>
  );
};
