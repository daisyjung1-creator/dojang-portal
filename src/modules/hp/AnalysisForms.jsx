import React from 'react';
import { Plus, X } from 'lucide-react';
import {
  GAP_FACTORS, GAP_LEGEND, PLAYERS, POOMSAE_QUALITIES, SWOT_BOXES, SWOT_SIDES, gapAverages, isFixedFactor, newGapRow, UNKNOWN,
} from './analysisData';

// Form bodies shared by the public /analysis page and the coach's review screen.
// readOnly = show only (athlete profile history).

export const PLAYER_COLOR = { self: 'var(--dp-hp-orange)', opp1: 'var(--dp-info)', opp2: 'var(--hp-testing)' };

const ink = 'var(--dp-ink)';
const soft = 'var(--dp-ink-soft)';
const faint = 'var(--dp-ink-faint)';
const line = 'var(--dp-line)';
const field = {
  width: '100%', boxSizing: 'border-box', border: '1px solid #D6D2C4', borderRadius: 8, padding: '9px 10px',
  fontSize: 15, fontFamily: 'inherit', color: ink, background: '#fff',
};

export function playerName(key, opp1, opp2) {
  if (key === 'self') return 'Me';
  if (key === 'opp1') return opp1 || 'Opponent 1';
  return opp2 || 'Opponent 2';
}

function Legend({ items }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', fontSize: 13, color: soft }}>
      {items.map(([k, label]) => (
        <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 12, height: 12, borderRadius: 3, background: PLAYER_COLOR[k] }} />{label}
        </span>
      ))}
    </div>
  );
}

// ---------------- Spider web ----------------
export function RadarChart({ scores, opp1, opp2, size = 320 }) {
  const n = POOMSAE_QUALITIES.length;
  const pad = 62;
  const r = size / 2 - pad;
  const cx = size / 2;
  const cy = size / 2;
  const pt = (i, v) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    return [cx + Math.cos(a) * r * (v / 10), cy + Math.sin(a) * r * (v / 10)];
  };
  const ring = (v) => POOMSAE_QUALITIES.map((_, i) => pt(i, v).join(',')).join(' ');
  return (
    <div>
      <svg viewBox={`-44 0 ${size + 88} ${size}`} style={{ width: '100%', maxWidth: size + 88, display: 'block', margin: '0 auto' }} role="img" aria-label="Spider web comparison">
        {[2, 4, 6, 8, 10].map((v) => (
          <polygon key={v} points={ring(v)} fill={v === 10 ? '#FBFAF7' : 'none'} stroke={line} strokeWidth={1} />
        ))}
        {POOMSAE_QUALITIES.map(([q, label], i) => {
          const [x, y] = pt(i, 10);
          const [lx, ly] = pt(i, 12.6);
          return (
            <g key={q}>
              <line x1={cx} y1={cy} x2={x} y2={y} stroke={line} />
              <text x={lx} y={ly} textAnchor={Math.abs(lx - cx) < 4 ? 'middle' : lx > cx ? 'start' : 'end'}
                dominantBaseline="middle" fontSize={13} fill={soft}>{label === 'Basic Technique' ? 'Basic Tech.' : label}</text>
            </g>
          );
        })}
        {[5, 10].map((v) => {
          const [, y] = pt(0, v);
          return <text key={v} x={cx + 4} y={y + 10} fontSize={9} fill={faint}>{v}</text>;
        })}
        {['opp2', 'opp1', 'self'].map((p) => {
          const s = scores?.[p] || {};
          if (!POOMSAE_QUALITIES.some(([q]) => s[q])) return null;
          const pts = POOMSAE_QUALITIES.map(([q], i) => pt(i, s[q] || 0));
          return (
            <g key={p}>
              <polygon points={pts.map((x) => x.join(',')).join(' ')} fill={PLAYER_COLOR[p]} fillOpacity={p === 'self' ? 0.22 : 0.1}
                stroke={PLAYER_COLOR[p]} strokeWidth={p === 'self' ? 2.5 : 1.75} strokeLinejoin="round" />
              {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={p === 'self' ? 3 : 2.5} fill={PLAYER_COLOR[p]} />)}
            </g>
          );
        })}
      </svg>
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: 4 }}>
        <Legend items={PLAYERS.map(([k]) => [k, playerName(k, opp1, opp2)])} />
      </div>
    </div>
  );
}

// ---------------- Poomsae player analysis ----------------
function ScorePicker({ value, onChange, color, max = 10, min = 1, readOnly }) {
  const vals = [];
  for (let v = min; v <= max; v += 1) vals.push(v);
  if (readOnly) return <b style={{ color, fontVariantNumeric: 'tabular-nums' }}>{value ?? '–'}</b>;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${vals.length}, minmax(0, 1fr))`, gap: 3, maxWidth: 420 }}>
      {vals.map((v) => {
        const on = value === v;
        return (
          <button key={v} type="button" onClick={() => onChange(on ? null : v)} aria-pressed={on} style={{
            height: 34, minWidth: 0, borderRadius: 7, border: `1px solid ${on ? color : line}`, background: on ? color : '#fff',
            color: on ? '#fff' : ink, fontSize: 14, fontWeight: on ? 700 : 400, cursor: 'pointer', fontFamily: 'inherit', padding: 0,
          }}>{v}</button>
        );
      })}
    </div>
  );
}

export function PoomsaeForm({ data, onChange, opp1, opp2, readOnly }) {
  const set = (p, q, v) => onChange({ ...data, scores: { ...data.scores, [p]: { ...data.scores[p], [q]: v } } });
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ background: '#fff', border: `1px solid ${line}`, borderRadius: 12, padding: '14px 10px' }}>
        <RadarChart scores={data.scores} opp1={opp1} opp2={opp2} />
      </div>
      {readOnly ? (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
            <thead>
              <tr>
                <th style={th} />
                {PLAYERS.map(([p]) => <th key={p} style={{ ...th, color: PLAYER_COLOR[p] }}>{playerName(p, opp1, opp2)}</th>)}
              </tr>
            </thead>
            <tbody>
              {POOMSAE_QUALITIES.map(([q, label]) => (
                <tr key={q}>
                  <td style={td}>{label}</td>
                  {PLAYERS.map(([p]) => <td key={p} style={{ ...td, textAlign: 'center' }}><ScorePicker readOnly value={data.scores?.[p]?.[q]} color={PLAYER_COLOR[p]} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        POOMSAE_QUALITIES.map(([q, label]) => (
          <div key={q} style={{ background: '#fff', border: `1px solid ${line}`, borderRadius: 12, padding: 14 }}>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>{label}</div>
            <div style={{ display: 'grid', gap: 10 }}>
              {PLAYERS.map(([p]) => (
                <div key={p}>
                  <div style={{ fontSize: 13, color: PLAYER_COLOR[p], fontWeight: 600, marginBottom: 4 }}>{playerName(p, opp1, opp2)}</div>
                  <ScorePicker value={data.scores?.[p]?.[q] ?? null} color={PLAYER_COLOR[p]} onChange={(v) => set(p, q, v)} />
                </div>
              ))}
            </div>
          </div>
        ))
      )}
      <NotesBox value={data.notes} readOnly={readOnly} onChange={(notes) => onChange({ ...data, notes })} />
    </div>
  );
}

const th = { textAlign: 'left', padding: '6px 8px', fontSize: 13, color: soft, fontWeight: 600, borderBottom: `1px solid ${line}` };
const td = { padding: '6px 8px', borderBottom: `1px solid ${line}`, verticalAlign: 'top' };

function NotesBox({ value, onChange, readOnly, label = 'Notes' }) {
  if (readOnly) {
    return value ? <div><div style={{ fontSize: 13, color: soft, fontWeight: 600 }}>{label}</div><div style={{ whiteSpace: 'pre-wrap', fontSize: 14 }}>{value}</div></div> : null;
  }
  return (
    <label style={{ display: 'block' }}>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>{label}</div>
      <textarea value={value || ''} onChange={(e) => onChange(e.target.value)} rows={3} style={{ ...field, resize: 'vertical' }} />
    </label>
  );
}

// ---------------- Sparring gap analysis ----------------
function GapScore({ value, onChange, color, readOnly }) {
  const unknown = value === UNKNOWN;
  if (readOnly) {
    return unknown ? <span style={{ color: faint, fontSize: 13 }}>Unknown</span> : <b style={{ color, fontVariantNumeric: 'tabular-nums' }}>{value ?? '–'}</b>;
  }
  const set = value != null;
  return (
    <select value={value ?? ''} onChange={(e) => {
      const v = e.target.value;
      onChange(v === '' ? null : v === UNKNOWN ? UNKNOWN : Number(v));
    }}
      style={{ ...field, padding: '8px 6px', borderColor: set && !unknown ? color : '#D6D2C4', color: unknown ? soft : set ? color : faint, fontWeight: set && !unknown ? 700 : 400 }}>
      <option value="">–</option>
      {GAP_LEGEND.map(([v, l]) => <option key={v} value={v}>{v} · {l}</option>)}
      <option value={UNKNOWN}>? · Unknown</option>
    </select>
  );
}

export function GapLegend() {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 10px', fontSize: 13, color: soft }}>
      {GAP_LEGEND.map(([v, l]) => <React.Fragment key={v}><b style={{ color: ink, textAlign: 'right' }}>{v}</b><span>{l}</span></React.Fragment>)}
      <b style={{ color: ink, textAlign: 'right' }}>?</b><span>Unknown — I don't know</span>
    </div>
  );
}

function GapSummary({ rows, opp1, opp2 }) {
  const avgs = gapAverages(rows);
  if (!avgs.length) return null;
  return (
    <div style={{ background: '#fff', border: `1px solid ${line}`, borderRadius: 12, padding: 14 }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>Average by factor</div>
      <div style={{ display: 'grid', gap: 10 }}>
        {avgs.map((f) => (
          <div key={f.factor}>
            <div style={{ fontSize: 13, color: soft, marginBottom: 4 }}>{f.factor}</div>
            {PLAYERS.map(([p]) => (
              <div key={p} style={{ display: 'flex', alignItems: 'center', gap: 8, height: 16 }}>
                <div style={{ flex: 1, background: 'var(--dp-canvas)', borderRadius: 4, height: 8 }}>
                  <div style={{ width: `${((f[p] ?? 0) / 6) * 100}%`, height: 8, borderRadius: 4, background: PLAYER_COLOR[p] }} />
                </div>
                <span style={{ width: 30, fontSize: 12, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{f[p] == null ? '–' : f[p].toFixed(1)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div style={{ marginTop: 10 }}><Legend items={PLAYERS.map(([k]) => [k, playerName(k, opp1, opp2)])} /></div>
    </div>
  );
}

export function GapForm({ data, onChange, opp1, opp2, readOnly }) {
  const rows = data.rows || [];
  const setRow = (i, patch) => onChange({ ...data, rows: rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const addRow = (factor) => {
    const last = rows.map((r) => r.factor).lastIndexOf(factor);
    const next = [...rows];
    next.splice(last + 1, 0, newGapRow(factor));
    onChange({ ...data, rows: next });
  };
  const removeRow = (i) => onChange({ ...data, rows: rows.filter((_, j) => j !== i) });

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      {!readOnly && (
        <div style={{ background: '#fff', border: `1px solid ${line}`, borderRadius: 12, padding: 14 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Legend</div>
          <GapLegend />
        </div>
      )}
      {GAP_FACTORS.map(({ id, example }) => {
        const list = rows.map((r, i) => [r, i]).filter(([r]) => r.factor === id);
        if (readOnly && !list.length) return null;
        return (
          <section key={id}>
            <h3 style={{ fontSize: 17, margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 4, height: 18, borderRadius: 2, background: 'var(--dp-hp-orange)' }} />{id}
              {!readOnly && <span style={{ fontSize: 13, fontWeight: 400, color: soft }}>{isFixedFactor(id) ? '· just score each one' : '· write your own'}</span>}
            </h3>
            <div style={{ display: 'grid', gap: 8 }}>
              {list.map(([r, i]) => (
                <div key={i} style={{ background: '#fff', border: `1px solid ${line}`, borderRadius: 12, padding: 12, position: 'relative' }}>
                  {readOnly || r.fixed ? (
                    <>
                      <div style={{ fontWeight: 700, fontSize: 15 }}>{r.type || '—'}</div>
                      {r.optimal && <div style={{ fontSize: 13, color: soft, marginTop: 2 }}>{r.optimal}</div>}
                    </>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8, paddingRight: 28 }}>
                      <label>
                        <div style={lbl}>Type</div>
                        <input value={r.type} onChange={(e) => setRow(i, { type: e.target.value })} placeholder={example.type} style={field} />
                      </label>
                      <label>
                        <div style={lbl}>Optimal conditions (description)</div>
                        <input value={r.optimal} onChange={(e) => setRow(i, { optimal: e.target.value })} placeholder={example.optimal} style={field} />
                      </label>
                    </div>
                  )}
                  {!readOnly && !r.fixed && (
                    <button type="button" onClick={() => removeRow(i)} aria-label="Remove row" style={{
                      position: 'absolute', top: 8, right: 8, border: 'none', background: 'none', cursor: 'pointer', color: faint, padding: 4,
                    }}><X size={16} /></button>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 8, marginTop: 10 }}>
                    {PLAYERS.map(([p]) => (
                      <div key={p}>
                        <div style={{ ...lbl, color: PLAYER_COLOR[p], fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{playerName(p, opp1, opp2)}</div>
                        <GapScore value={r[p]} color={PLAYER_COLOR[p]} readOnly={readOnly} onChange={(v) => setRow(i, { [p]: v })} />
                      </div>
                    ))}
                  </div>
                  {readOnly ? (r.notes && <div style={{ fontSize: 13, marginTop: 8, whiteSpace: 'pre-wrap' }}><span style={{ color: soft }}>Notes: </span>{r.notes}</div>) : (
                    <input value={r.notes} onChange={(e) => setRow(i, { notes: e.target.value })} placeholder="Notes" style={{ ...field, marginTop: 8 }} />
                  )}
                </div>
              ))}
              {!readOnly && !isFixedFactor(id) && (
                <button type="button" onClick={() => addRow(id)} style={{
                  border: `1px dashed ${line}`, background: 'transparent', borderRadius: 10, padding: '9px 12px', fontSize: 14,
                  color: soft, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'inherit', justifySelf: 'start',
                }}><Plus size={15} /> Add a {id.toLowerCase()} row</button>
              )}
            </div>
          </section>
        );
      })}
      <GapSummary rows={rows} opp1={opp1} opp2={opp2} />
      <NotesBox value={data.notes} readOnly={readOnly} onChange={(notes) => onChange({ ...data, notes })} label="Overall notes" />
    </div>
  );
}
const lbl = { fontSize: 12, color: soft, marginBottom: 4 };

// ---------------- SWOT ----------------
const SWOT_TINT = { s: 'var(--dp-success-tint)', w: 'var(--dp-danger-tint)', o: 'var(--dp-info-tint, #E7EEF5)', t: 'var(--dp-warning-tint)' };
const SWOT_INK = { s: 'var(--dp-success)', w: 'var(--dp-danger)', o: 'var(--dp-info)', t: 'var(--dp-warning)' };

function SwotBox({ k, label, question, example, data, onChange, readOnly }) {
  return (
    <div style={{ background: SWOT_TINT[k], borderRadius: 12, padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6 }}>
        <span style={{ fontSize: 22, fontWeight: 800, color: SWOT_INK[k], fontFamily: 'var(--dp-font-display)' }}>{k.toUpperCase()}</span>
        <span style={{ fontSize: 15, fontWeight: 700, color: SWOT_INK[k] }}>{label}</span>
      </div>
      {readOnly ? (
        <div style={{ whiteSpace: 'pre-wrap', fontSize: 14, minHeight: 20 }}>{data[k] || '—'}</div>
      ) : (
        <>
          <div style={{ fontSize: 14, color: ink, fontWeight: 600 }}>{question}</div>
          <div style={{ fontSize: 13, color: soft, margin: '2px 0 8px' }}>{example}</div>
          <textarea value={data[k] || ''} onChange={(e) => onChange({ ...data, [k]: e.target.value })} rows={5}
            placeholder="One idea per line" style={{ ...field, resize: 'vertical' }} />
        </>
      )}
    </div>
  );
}

export function SwotForm({ data, onChange, readOnly, discipline = 'sparring' }) {
  return (
    <div style={{ display: 'grid', gap: 18 }}>
      {!readOnly && (
        <div style={{ background: '#fff', border: `1px solid ${line}`, borderRadius: 12, padding: 14, fontSize: 14, lineHeight: 1.5 }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>How SWOT works</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 10px' }}>
            <b>S + W</b><span><b>Internal</b> — about you. Things you can control and work on in training.</span>
            <b>O + T</b><span><b>External</b> — around you. Things you can't control, but can get ready for.</span>
          </div>
          <div style={{ color: soft, marginTop: 8 }}>
            Think about everything, not just matches: training, practice at home, school, sleep, food, friends and family.
            Quick test: if it's about you and you can change it yourself, it's internal (S or W). If it's outside you, it's external (O or T).
          </div>
        </div>
      )}
      {['internal', 'external'].map((side) => (
        <section key={side}>
          <div style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 16, fontWeight: 700 }}>{SWOT_SIDES[side].title}</div>
            {!readOnly && <div style={{ fontSize: 13, color: soft }}>{SWOT_SIDES[side].text}</div>}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
            {SWOT_BOXES.filter((b) => b[2] === side).map(([k, label, , question, ex]) => (
              <SwotBox key={k} k={k} label={label} question={question} example={ex[discipline] || ex.sparring}
                data={data} onChange={onChange} readOnly={readOnly} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function AnalysisBody({ kind, discipline, data, onChange, opp1, opp2, readOnly }) {
  if (kind === 'poomsae_player') return <PoomsaeForm data={data} onChange={onChange} opp1={opp1} opp2={opp2} readOnly={readOnly} />;
  if (kind === 'sparring_gap') return <GapForm data={data} onChange={onChange} opp1={opp1} opp2={opp2} readOnly={readOnly} />;
  return <SwotForm data={data} onChange={onChange} readOnly={readOnly} discipline={discipline} />;
}
