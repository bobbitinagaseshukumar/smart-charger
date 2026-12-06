import React from 'react';

export interface AppHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}

export const AppHeader: React.FC<AppHeaderProps> = ({ title, subtitle, actions }) => {
  return (
    <div className="dash-page-header">
      <div style={{ minWidth: 0, flex: '1 1 220px' }}>
        <h1 style={{ margin: 0, fontSize: 'clamp(20px, 3.8vw, 24px)', fontWeight: 700, letterSpacing: '-0.02em', overflowWrap: 'break-word' }}>
          {title}
        </h1>
        {subtitle && (
          <p style={{ margin: '4px 0 0', fontSize: 14, color: 'var(--text-muted)', lineHeight: 1.45 }}>
            {subtitle}
          </p>
        )}
      </div>
      {actions && <div className="dash-page-actions">{actions}</div>}
    </div>
  );
};
