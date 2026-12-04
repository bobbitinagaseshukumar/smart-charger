import React from 'react';
import { Zap } from 'lucide-react';

export const AppLoader: React.FC<{
  label?: string;
  fullScreen?: boolean;
}> = ({ label = 'Initializing Smart Switch...', fullScreen = false }) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className={fullScreen ? 'ss-loader-stage ss-loader-fullscreen' : 'ss-loader-stage'}
    >
      <div className="ss-loader-orbit" aria-hidden="true">
        <div className="ss-loader-glow" />
        <div className="ss-loader-ring ss-loader-ring-outer" />
        <div className="ss-loader-ring ss-loader-ring-mid" />
        <div className="ss-loader-ring ss-loader-ring-inner" />
        <span className="ss-loader-particle ss-loader-particle-a" />
        <span className="ss-loader-particle ss-loader-particle-b" />
        <span className="ss-loader-particle ss-loader-particle-c" />
        <div className="ss-loader-core">
          <Zap size={20} strokeWidth={2.4} />
        </div>
      </div>

      <div className="ss-loader-brand">SMART SWITCH</div>
      <span className="ss-loader-label">{label}</span>
      <div className="ss-loader-track" aria-hidden="true">
        <div className="ss-loader-fill" />
      </div>
    </div>
  );
};
