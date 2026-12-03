import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { AppButton } from './AppButton';

export interface ErrorStateProps {
  title?: string;
  message: string;
  code?: string;
  onRetry?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Unable to load data',
  message,
  code,
  onRetry,
}) => {
  return (
    <div
      role="alert"
      className="card"
      style={{
        borderColor: 'var(--danger)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--danger)' }}>
        <AlertTriangle size={20} />
        <strong style={{ fontSize: 15 }}>{title}</strong>
        {code && <span className="badge badge-danger">{code}</span>}
      </div>
      <p style={{ margin: 0, fontSize: 14, color: 'var(--text-secondary)' }}>{message}</p>
      {onRetry && (
        <div>
          <AppButton
            variant="outline"
            size="sm"
            icon={<RefreshCw size={14} />}
            onClick={onRetry}
          >
            Retry
          </AppButton>
        </div>
      )}
    </div>
  );
};
