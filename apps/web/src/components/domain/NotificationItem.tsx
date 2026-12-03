import React from 'react';
import { Bell, Check } from 'lucide-react';
import type { AppNotification } from '@smart-switch/shared-types';

export const NotificationItem: React.FC<{
  item: AppNotification;
  onMarkRead: (id: string) => void;
}> = ({ item, onMarkRead }) => {
  return (
    <div
      className="card"
      style={{
        borderColor: item.isRead ? 'var(--border)' : 'var(--accent)',
        display: 'flex',
        justifyContent: 'space-between',
        gap: 16,
        alignItems: 'flex-start',
      }}
    >
      <div style={{ display: 'flex', gap: 12 }}>
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            background: item.isRead ? 'var(--surface-muted)' : 'var(--accent-soft)',
            color: item.isRead ? 'var(--text-muted)' : 'var(--accent)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Bell size={16} />
        </div>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15 }}>{item.title}</strong>
            <span className="badge badge-neutral">{item.category}</span>
          </div>
          <p style={{ margin: '4px 0', fontSize: 14, color: 'var(--text-secondary)' }}>
            {item.body}
          </p>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {new Date(item.createdAt).toLocaleString()}
            {item.deviceName ? ` • ${item.deviceName}` : ''}
          </div>
        </div>
      </div>

      {!item.isRead && (
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => onMarkRead(item.id)}
        >
          <Check size={14} /> Mark Read
        </button>
      )}
    </div>
  );
};
