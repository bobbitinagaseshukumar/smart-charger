import React from 'react';
import { Loader2 } from 'lucide-react';

export const AppLoader: React.FC<{ label?: string }> = ({ label = 'Loading...' }) => {
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 40,
        gap: 12,
        color: 'var(--text-muted)',
      }}
    >
      <Loader2 size={28} style={{ animation: 'spin 1s linear infinite', color: 'var(--accent)' }} />
      <span style={{ fontSize: 14 }}>{label}</span>
    </div>
  );
};
