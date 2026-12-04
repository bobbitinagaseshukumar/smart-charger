import React, { useState } from 'react';

export interface SimpleBarDatum {
  label: string;
  value: number;
  secondaryLabel?: string;
}

export const InteractiveBarChart: React.FC<{
  title: string;
  subtitle?: string;
  unit: string;
  data: SimpleBarDatum[];
  emptyMessage?: string;
  color?: string;
}> = ({
  title,
  subtitle,
  unit,
  data,
  emptyMessage = 'Not enough recorded data for this period.',
  color = 'var(--accent)',
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const sliced = data.slice(-14);
  const maxVal = Math.max(1, ...sliced.map((d) => d.value));

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">{title}</h3>
          {subtitle && <p className="card-subtitle">{subtitle}</p>}
        </div>
        <span className="badge badge-neutral">Unit: {unit}</span>
      </div>

      {sliced.length === 0 ? (
        <p style={{ margin: '12px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
          {emptyMessage}
        </p>
      ) : (
        <>
          <div style={{ minHeight: 20, fontSize: 12, color: 'var(--info)', marginBottom: 6 }}>
            {hoveredIdx !== null && sliced[hoveredIdx]
              ? `${sliced[hoveredIdx].label}: ${sliced[hoveredIdx].value} ${unit}${
                  sliced[hoveredIdx].secondaryLabel ? ` (${sliced[hoveredIdx].secondaryLabel})` : ''
                }`
              : 'Hover or focus a bar to inspect values.'}
          </div>
          <svg
            viewBox={`0 0 ${Math.max(320, sliced.length * 46 + 24)} 155`}
            style={{ width: '100%', height: 'auto', minHeight: 120, maxHeight: 190, display: 'block' }}
            role="img"
            aria-label={title}
          >
            <line x1="12" y1="120" x2={Math.max(308, sliced.length * 46 + 12)} y2="120" stroke="var(--border)" />
            {sliced.map((d, idx) => {
              const h = d.value > 0 ? Math.max(4, Math.round((d.value / maxVal) * 95)) : 0;
              const x = idx * 46 + 18;
              const active = hoveredIdx === idx;
              return (
                <g
                  key={d.label}
                  tabIndex={0}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onFocus={() => setHoveredIdx(idx)}
                  style={{ cursor: 'pointer' }}
                >
                  <title>{`${d.label}: ${d.value} ${unit}`}</title>
                  <rect
                    x={x}
                    y={120 - h}
                    width={28}
                    height={h}
                    rx={4}
                    fill={active ? 'var(--info)' : color}
                    opacity={active ? 1 : 0.88}
                  />
                  <text
                    x={x + 14}
                    y={114 - h}
                    textAnchor="middle"
                    fontSize="9"
                    fill="var(--text-secondary)"
                  >
                    {d.value}
                  </text>
                  <text
                    x={x + 14}
                    y={138}
                    textAnchor="middle"
                    fontSize="9"
                    fill="var(--text-muted)"
                  >
                    {d.label.length > 7 ? d.label.slice(-5) : d.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </>
      )}
    </div>
  );
};

export const HorizontalBreakdownCard: React.FC<{
  title: string;
  subtitle?: string;
  items: Array<{ label: string; value: number; unit: string; color?: string }>;
  emptyMessage?: string;
}> = ({
  title,
  subtitle,
  items,
  emptyMessage = 'Not enough data yet.',
}) => {
  const total = items.reduce((acc, i) => acc + i.value, 0);
  const maxVal = Math.max(1, ...items.map((i) => i.value));

  return (
    <div className="card">
      <h3 className="card-title">{title}</h3>
      {subtitle && <p className="card-subtitle" style={{ marginBottom: 12 }}>{subtitle}</p>}
      {items.length === 0 || total === 0 ? (
        <p style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
          {emptyMessage}
        </p>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {items.map((item) => (
            <div key={item.label}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6, fontSize: 12, marginBottom: 4 }}>
                <strong>{item.label}</strong>
                <span>
                  {item.value} {item.unit} ({Math.round((item.value / total) * 100)}%)
                </span>
              </div>
              <div style={{ height: 8, borderRadius: 99, background: 'var(--surface-muted)', overflow: 'hidden' }}>
                <div
                  style={{
                    width: `${Math.max(4, Math.round((item.value / maxVal) * 100))}%`,
                    height: '100%',
                    background: item.color ?? 'var(--accent)',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
