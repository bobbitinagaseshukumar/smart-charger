import React from 'react';

export interface PercentageSliderProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  error?: string;
  onChange: (next: number) => void;
}

export const PercentageSlider: React.FC<PercentageSliderProps> = ({
  label,
  value,
  min = 0,
  max = 100,
  error,
  onChange,
}) => {
  const id = `slider-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <div className="field">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <label htmlFor={id} className="field-label">
          {label}
        </label>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="number"
            min={min}
            max={max}
            aria-label={`${label} numeric input`}
            value={value}
            onChange={(e) => {
              const parsed = parseInt(e.target.value, 10);
              onChange(Number.isNaN(parsed) ? 0 : parsed);
            }}
            className="input"
            style={{ width: 80, minHeight: 36, textAlign: 'right' }}
          />
          <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>%</span>
        </div>
      </div>

      <input
        id={id}
        type="range"
        min={min}
        max={max}
        value={Math.min(max, Math.max(min, value))}
        onChange={(e) => onChange(parseInt(e.target.value, 10))}
        className="range-slider"
      />
      {error && (
        <span className="field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
};
