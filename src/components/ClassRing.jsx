import React from 'react';

// Donut: classes done against what's expected for the period.
export default function ClassRing({ label, value, goal, sub, done }) {
  const size = 96, w = 9, rad = (size - w) / 2, circ = 2 * Math.PI * rad;
  const v = value == null ? 0 : value;
  const pct = goal ? Math.min(v / goal, 1) : 0;
  const color = done || (goal && v >= goal) ? 'var(--dp-success)' : 'var(--dp-ink)';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 210 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${label}: ${value ?? '—'}${goal ? ` of ${goal}` : ''}`}>
        <circle cx={size / 2} cy={size / 2} r={rad} fill="none" stroke="var(--dp-line)" strokeWidth={w} />
        {pct > 0 && <circle cx={size / 2} cy={size / 2} r={rad} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeDasharray={`${circ * pct} ${circ}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
        <text x="50%" y="47%" textAnchor="middle" dominantBaseline="middle" style={{ fontSize: 24, fontWeight: 700, fill: 'var(--dp-ink)', fontVariantNumeric: 'tabular-nums' }}>{value == null ? '…' : value}</text>
        {goal ? <text x="50%" y="70%" textAnchor="middle" dominantBaseline="middle" style={{ fontSize: 12, fill: 'var(--dp-ink-soft)' }}>of {goal}</text> : null}
      </svg>
      <div>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{label}</div>
        {sub && <div style={{ fontSize: 12.5, color: 'var(--dp-ink-soft)', marginTop: 2 }}>{sub}</div>}
      </div>
    </div>
  );
}

