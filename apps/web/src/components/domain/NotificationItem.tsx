import React from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  MailOpen,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import type { AppNotification } from '@smart-switch/shared-types';

function resolveVisualStyle(item: AppNotification) {
  if (item.severity === 'critical' || item.category === 'SAFETY_FAULT') {
    return {
      icon: <ShieldAlert size={16} />,
      accent: 'var(--danger)',
      bg: 'var(--danger-soft)',
      label: 'Critical Alert',
      badgeClass: 'badge-danger',
    };
  }
  if (item.severity === 'warning') {
    return {
      icon: <AlertTriangle size={16} />,
      accent: 'var(--warning)',
      bg: 'var(--warning-soft)',
      label: 'Warning',
      badgeClass: 'badge-warning',
    };
  }
  if (item.category === 'SECURITY' || item.category === 'ACCOUNT' || item.category === 'SECURITY_ALERT') {
    return {
      icon: <ShieldCheck size={16} />,
      accent: 'var(--accent)',
      bg: 'var(--accent-soft)',
      label: 'Security',
      badgeClass: 'badge-info',
    };
  }
  if (item.category === 'CHARGING' || item.category === 'AUTOMATION' || item.category === 'CHARGING_STARTED' || item.category === 'TARGET_REACHED') {
    return {
      icon: <Zap size={16} />,
      accent: 'var(--success)',
      bg: 'var(--success-soft)',
      label: 'Charging Activity',
      badgeClass: 'badge-success',
    };
  }
  if (item.category === 'DEVICE' || item.category === 'DEVICE_DISCONNECTED' || item.category === 'DEVICE_RECONNECTED') {
    return {
      icon: <Cpu size={16} />,
      accent: 'var(--info)',
      bg: 'var(--info-soft)',
      label: 'Device Status',
      badgeClass: 'badge-info',
    };
  }
  if (item.notificationType?.includes('completed') || item.notificationType?.includes('recovery')) {
    return {
      icon: <CheckCircle2 size={16} />,
      accent: 'var(--success)',
      bg: 'var(--success-soft)',
      label: 'Success',
      badgeClass: 'badge-success',
    };
  }
  return {
    icon: <Bell size={16} />,
    accent: 'var(--accent)',
    bg: 'var(--accent-soft)',
    label: 'Information',
    badgeClass: 'badge-neutral',
  };
}

export const NotificationItem: React.FC<{
  item: AppNotification;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  onMarkRead: (id: string) => void;
  onMarkUnread?: (id: string) => void;
  onDelete?: (id: string) => void;
}> = ({ item, selected, onToggleSelect, onMarkRead, onMarkUnread, onDelete }) => {
  const visual = resolveVisualStyle(item);

  return (
    <div
      className="card"
      style={{
        borderColor: item.severity === 'critical' && !item.isRead
          ? 'var(--danger)'
          : item.isRead
            ? 'var(--border)'
            : 'var(--accent)',
        display: 'flex',
        justifyContent: 'space-between',
        gap: 16,
        alignItems: 'flex-start',
        flexWrap: 'wrap',
      }}
    >
      <div style={{ display: 'flex', gap: 12, flex: '1 1 220px', minWidth: 0 }}>
        {onToggleSelect && (
          <input
            type="checkbox"
            aria-label={`Select notification ${item.title}`}
            checked={Boolean(selected)}
            onChange={() => onToggleSelect(item.id)}
            style={{ marginTop: 10 }}
          />
        )}
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            background: item.isRead ? 'var(--surface-muted)' : visual.bg,
            color: item.isRead ? 'var(--text-muted)' : visual.accent,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {visual.icon}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 15 }}>{item.title}</strong>
            <span className={`badge ${visual.badgeClass}`}>{visual.label}</span>
            {item.priority && <span className="badge badge-neutral">{item.priority}</span>}
            {!item.isRead && <span className="badge badge-info">Unread</span>}
            {item.deliveryStatus && (
              <span className="badge badge-neutral" style={{ fontSize: 11 }}>
                {item.deliveryStatus}
              </span>
            )}
          </div>
          <p style={{ margin: '6px 0', fontSize: 14, color: 'var(--text-secondary)' }}>
            {item.body}
          </p>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {new Date(item.createdAt).toLocaleString()}
            {item.deviceName ? ` • Device: ${item.deviceName}` : ''}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Link
          to={`/app/notifications/${encodeURIComponent(item.id)}`}
          className="btn btn-ghost btn-sm"
        >
          <Eye size={14} /> Details
        </Link>
        {!item.isRead ? (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => onMarkRead(item.id)}
          >
            <Check size={14} /> Mark Read
          </button>
        ) : (
          onMarkUnread && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => onMarkUnread(item.id)}
            >
              <MailOpen size={14} /> Mark Unread
            </button>
          )
        )}
        {onDelete && (
          <button
            type="button"
            aria-label={`Delete notification ${item.title}`}
            className="btn btn-ghost btn-sm"
            onClick={() => onDelete(item.id)}
          >
            <Trash2 size={14} color="var(--danger)" />
          </button>
        )}
      </div>
    </div>
  );
};
