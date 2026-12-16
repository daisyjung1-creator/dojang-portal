import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Copy, ExternalLink, ListChecks, Plus, X } from 'lucide-react';
import Modal from '../../components/Modal';
import { askConfirm } from '../../lib/dialogs';
import { styles } from '../../lib/uiStyles';
import { AnalysisBody } from './AnalysisForms';
import { DEFAULT_GAP_QUESTIONS, FIXED_FACTORS, deleteAnalysis, formTitle, loadAnalyses, loadAthleteAnalyses, loadGapQuestions, normalizeQuestions, saveAnalysis, saveGapQuestions, shortDay } from './analysisData';
import { HP_ORANGE } from './ytpTheme';

// HP Plans → Analysis: the shared form link, submissions waiting for review, and approved analyses.

const formUrl = () => `${window.location.origin}/analysis`;
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');

// Best guess of which HP athlete typed this name (exact, then first name).
function guessAthlete(name, athletes) {
  const n = norm(name);
  const exact = athletes.find((a) => norm(a.display_name) === n);
  if (exact) return exact.id;
  const first = norm(String(name).split(' ')[0]);
  const hits = athletes.filter((a) => norm(String(a.display_name).split(' ')[0]) === first);
  return hits.length === 1 ? hits[0].id : '';
}

function Pill({ children, tone = 'soft' }) {
  const t = tone === 'orange' ? { background: 'var(--hp-orange-tint)', color: 'var(--hp-orange-deep)' } : { background: 'var(--dp-canvas)', color: 'var(--dp-ink-soft)' };
  return <span style={{ ...t, borderRadius: 999, padding: '2px 9px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{children}</span>;
}

function Row({ a, athleteName, onOpen }) {
  return (
    <button type="button" onClick={() => onOpen(a)} style={{
      all: 'unset', boxSizing: 'border-box', width: '100%', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 12,
      padding: '12px 16px', borderTop: '1px solid var(--dp-line)',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--dp-ink)' }}>
          {athleteName || a.submitted_name}
          {athleteName && norm(athleteName) !== norm(a.submitted_name) && <span style={{ fontWeight: 400, color: 'var(--dp-ink-faint)' }}> · typed "{a.submitted_name}"</span>}
        </div>
        <div style={{ fontSize: 13, color: 'var(--dp-ink-soft)', marginTop: 2 }}>
          {formTitle(a)}{a.opponent1 ? ` · vs ${a.opponent1}${a.opponent2 ? `, ${a.opponent2}` : ''}` : ''}
        </div>
      </div>
      <span style={{ fontSize: 13, color: 'var(--dp-ink-faint)', whiteSpace: 'nowrap' }}>{shortDay(a.submitted_at)}</span>
    </button>
  );
}

export default function AnalysisPanel({ athletes }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [copied, setCopied] = useState(false);
  const [filter, setFilter] = useState('');
  const [editQs, setEditQs] = useState(false);

  const reload = () => loadAnalyses().then(setList).catch((e) => setError(e.message || String(e)));
  useEffect(() => { reload(); }, []);

  const nameOf = useMemo(() => Object.fromEntries(athletes.map((a) => [a.id, a.display_name])), [athletes]);
  const pending = (list || []).filter((a) => a.status === 'submitted');
  const approved = (list || []).filter((a) => a.status === 'approved' && (!filter || a.athlete_id === filter));

  const copy = async () => {
    try { await navigator.clipboard.writeText(formUrl()); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ }
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ ...styles.card, padding: 16, borderTop: `3px solid ${HP_ORANGE}` }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Athlete form link</div>
        <div style={{ fontSize: 13, color: 'var(--dp-ink-soft)', marginBottom: 10 }}>
          One link for every athlete. They type their name, pick Poomsae Player Analysis, Sparring Gap Analysis or SWOT, and send it here for review.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <code style={{ background: 'var(--dp-canvas)', border: '1px solid var(--dp-line)', borderRadius: 6, padding: '8px 10px', fontSize: 13, flex: '1 1 240px' }}>{formUrl()}</code>
          <button type="button" className="dp-btn" onClick={copy}>{copied ? <><Check size={15} /> Copied</> : <><Copy size={15} /> Copy</>}</button>
          <a className="dp-btn" href="/analysis" target="_blank" rel="noreferrer"><ExternalLink size={15} /> Open</a>
          <button type="button" className="dp-btn" onClick={() => setEditQs(true)}><ListChecks size={15} /> Gap questions</button>
        </div>
      </div>

      {error && <div style={{ ...styles.card, padding: 16, color: 'var(--dp-danger)' }}>Couldn't load analyses: {error}</div>}

      <div style={styles.card}>
        <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 8 }}>
          <b style={{ fontSize: 15 }}>To review</b>
          {pending.length > 0 && <Pill tone="orange">{pending.length}</Pill>}
        </div>
        {!list && !error && <div style={{ padding: '0 16px 14px', color: 'var(--dp-ink-soft)', fontSize: 14 }}>Loading...</div>}
        {list && !pending.length && <div style={{ padding: '0 16px 14px', color: 'var(--dp-ink-soft)', fontSize: 14 }}>Nothing waiting. New forms from athletes show up here.</div>}
        {pending.map((a) => <Row key={a.id} a={a} athleteName={nameOf[a.athlete_id]} onOpen={setOpen} />)}
      </div>

      <div style={styles.card}>
        <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <b style={{ fontSize: 15, flex: 1 }}>Approved</b>
          <select className="dp-select" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ minWidth: 180 }}>
            <option value="">All athletes</option>
            {athletes.map((a) => <option key={a.id} value={a.id}>{a.display_name}</option>)}
          </select>
        </div>
        {list && !approved.length && <div style={{ padding: '0 16px 14px', color: 'var(--dp-ink-soft)', fontSize: 14 }}>No approved analyses yet.</div>}
        {approved.map((a) => <Row key={a.id} a={a} athleteName={nameOf[a.athlete_id]} onOpen={setOpen} />)}
      </div>

      {editQs && <GapQuestionsModal onClose={() => setEditQs(false)} />}
      {open && (
        <ReviewModal analysis={open} athletes={athletes} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); reload(); }} />
      )}
    </div>
  );
}

function ReviewModal({ analysis, athletes, onClose, onSaved }) {
  const isNew = analysis.status === 'submitted';
  const [athleteId, setAthleteId] = useState(analysis.athlete_id || guessAthlete(analysis.submitted_name, athletes));
  const [data, setData] = useState(analysis.data);
  const [opp1, setOpp1] = useState(analysis.opponent1 || '');
  const [opp2, setOpp2] = useState(analysis.opponent2 || '');
  const [note, setNote] = useState(analysis.coach_note || '');
  const [edit, setEdit] = useState(isNew);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const hasOpp = analysis.kind !== 'swot';

  const run = async (fn) => {
    setBusy(true); setErr('');
    try { await fn(); onSaved(); } catch (e) { setErr(e.message || String(e)); setBusy(false); }
  };
  const patch = (status) => ({
    athlete_id: athleteId || null, data, coach_note: note.trim() || null,
    opponent1: hasOpp ? opp1.trim() || null : null, opponent2: hasOpp ? opp2.trim() || null : null,
    status, reviewed_at: new Date().toISOString(),
  });
  const approve = () => {
    if (!athleteId) { setErr('Pick the athlete first.'); return; }
    run(() => saveAnalysis(analysis.id, patch('approved')));
  };
  const reject = async () => {
    if (await askConfirm('Reject this form? It won\'t go on any profile.', { confirmLabel: 'Reject' })) run(() => saveAnalysis(analysis.id, { status: 'rejected', reviewed_at: new Date().toISOString() }));
  };
  const remove = async () => {
    if (await askConfirm('Delete this analysis? This can\'t be undone.', { confirmLabel: 'Delete' })) run(() => deleteAnalysis(analysis.id));
  };

  const footer = isNew ? (
    <>
      <button type="button" className="dp-btn" onClick={reject} disabled={busy} style={{ marginRight: 'auto' }}>Reject</button>
      <button type="button" className="dp-btn" onClick={onClose} disabled={busy}>Later</button>
      <button type="button" className="dp-btn dp-btn-primary" onClick={approve} disabled={busy} style={{ background: HP_ORANGE, borderColor: HP_ORANGE }}>
        <Check size={15} /> Approve &amp; add to profile
      </button>
    </>
  ) : (
    <>
      <button type="button" className="dp-btn dp-btn-danger" onClick={remove} disabled={busy} style={{ marginRight: 'auto' }}>Delete</button>
      {edit ? (
        <button type="button" className="dp-btn dp-btn-primary" onClick={approve} disabled={busy} style={{ background: HP_ORANGE, borderColor: HP_ORANGE }}>Save</button>
      ) : (
        <button type="button" className="dp-btn" onClick={() => setEdit(true)}>Edit</button>
      )}
    </>
  );

  return (
    <Modal title={`${formTitle(analysis)} · ${analysis.submitted_name}`} onClose={onClose} footer={footer} maxWidth={760}>
      <div style={{ display: 'grid', gap: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          <label>
            <div style={{ fontSize: 13, color: 'var(--dp-ink-soft)', marginBottom: 4 }}>Athlete profile</div>
            <select className="dp-select" value={athleteId} onChange={(e) => setAthleteId(e.target.value)} disabled={!edit} style={{ width: '100%' }}>
              <option value="">Pick an athlete…</option>
              {athletes.map((a) => <option key={a.id} value={a.id}>{a.display_name}</option>)}
            </select>
            <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)', marginTop: 3 }}>Typed: "{analysis.submitted_name}" · sent {shortDay(analysis.submitted_at)}</div>
          </label>
          {hasOpp && edit && (
            <>
              <label><div style={{ fontSize: 13, color: 'var(--dp-ink-soft)', marginBottom: 4 }}>Opponent 1</div><input className="dp-input" value={opp1} onChange={(e) => setOpp1(e.target.value)} style={{ width: '100%', boxSizing: 'border-box' }} /></label>
              <label><div style={{ fontSize: 13, color: 'var(--dp-ink-soft)', marginBottom: 4 }}>Opponent 2</div><input className="dp-input" value={opp2} onChange={(e) => setOpp2(e.target.value)} style={{ width: '100%', boxSizing: 'border-box' }} /></label>
            </>
          )}
        </div>
        {isNew && <div style={{ fontSize: 13, color: 'var(--dp-ink-soft)' }}>You can fix any score or text before approving.</div>}
        <AnalysisBody kind={analysis.kind} discipline={analysis.discipline} data={data} onChange={setData} opp1={opp1} opp2={opp2} readOnly={!edit} />
        <label>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Coach note</div>
          {edit ? (
            <textarea className="dp-input" value={note} onChange={(e) => setNote(e.target.value)} rows={3} style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical' }} />
          ) : <div style={{ fontSize: 14, whiteSpace: 'pre-wrap', color: note ? 'var(--dp-ink)' : 'var(--dp-ink-faint)' }}>{note || 'No note'}</div>}
        </label>
        {err && <div style={{ color: 'var(--dp-danger)', fontSize: 14 }}>{err}</div>}
      </div>
    </Modal>
  );
}

// Athlete profile → Analysis: approved analyses, newest first.
export function AthleteAnalyses({ athlete }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState(null);
  useEffect(() => { loadAthleteAnalyses(athlete.id).then(setList).catch((e) => setError(e.message || String(e))); }, [athlete.id]);

  if (error) return <div style={{ ...styles.card, padding: 16, color: 'var(--dp-danger)' }}>Couldn't load analyses: {error}</div>;
  if (!list) return <div style={{ color: 'var(--dp-ink-soft)' }}>Loading...</div>;
  if (!list.length) return <div style={{ ...styles.card, padding: 16, color: 'var(--dp-ink-soft)' }}>No approved analyses yet. Forms {athlete.display_name} sends show up in HP Plans → Analysis for review first.</div>;
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {list.map((a) => {
        const on = openId === a.id;
        return (
          <div key={a.id} style={styles.card}>
            <button type="button" onClick={() => setOpenId(on ? null : a.id)} style={{ all: 'unset', boxSizing: 'border-box', width: '100%', cursor: 'pointer', padding: '12px 16px', display: 'flex', gap: 12, alignItems: 'center' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{formTitle(a)}</div>
                {a.opponent1 && <div style={{ fontSize: 13, color: 'var(--dp-ink-soft)' }}>vs {a.opponent1}{a.opponent2 ? `, ${a.opponent2}` : ''}</div>}
              </div>
              <span style={{ fontSize: 13, color: 'var(--dp-ink-faint)' }}>{shortDay(a.submitted_at)}</span>
            </button>
            {on && (
              <div style={{ padding: '4px 16px 16px', display: 'grid', gap: 12 }}>
                <AnalysisBody kind={a.kind} discipline={a.discipline} data={a.data} opp1={a.opponent1} opp2={a.opponent2} readOnly />
                {a.coach_note && <div style={{ background: 'var(--hp-orange-tint)', borderRadius: 8, padding: 10, fontSize: 14 }}><b>Coach note: </b>{a.coach_note}</div>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Settings: the set questions athletes score in the Sparring Gap Analysis (Logistics, Mental, Physical).
// Changes apply to new forms only; forms already sent keep the questions they were filled with.
function GapQuestionsModal({ onClose }) {
  const [qs, setQs] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { loadGapQuestions().then(setQs); }, []);

  const setList = (f, list) => setQs({ ...qs, [f]: list });
  const edit = (f, i, k, v) => setList(f, qs[f].map((q, j) => (j === i ? (k === 0 ? [v, q[1]] : [q[0], v]) : q)));
  const move = (f, i, d) => {
    const l = [...qs[f]];
    [l[i], l[i + d]] = [l[i + d], l[i]];
    setList(f, l);
  };
  const reset = async () => {
    if (await askConfirm('Put back the original questions?', { confirmLabel: 'Reset' })) setQs(normalizeQuestions(DEFAULT_GAP_QUESTIONS));
  };
  const save = async () => {
    setBusy(true); setErr('');
    try { await saveGapQuestions(qs); onClose(); } catch (e) { setErr(e.message || String(e)); setBusy(false); }
  };
  const iconBtn = { border: 'none', background: 'none', cursor: 'pointer', padding: 4, color: 'var(--dp-ink-faint)' };

  return (
    <Modal title="Gap Analysis questions" onClose={onClose} maxWidth={720} footer={(
      <>
        <button type="button" className="dp-btn" onClick={reset} disabled={busy || !qs} style={{ marginRight: 'auto' }}>Reset to original</button>
        <button type="button" className="dp-btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="dp-btn dp-btn-primary" onClick={save} disabled={busy || !qs} style={{ background: HP_ORANGE, borderColor: HP_ORANGE }}>Save</button>
      </>
    )}>
      {!qs ? <div style={{ color: 'var(--dp-ink-soft)' }}>Loading...</div> : (
        <div style={{ display: 'grid', gap: 18 }}>
          <div style={{ fontSize: 13, color: 'var(--dp-ink-soft)' }}>
            Athletes only score these. Tactics and Technique stay open for athletes to write their own. Changes apply to new forms; forms already sent keep their questions.
          </div>
          {FIXED_FACTORS.map((f) => (
            <section key={f}>
              <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 8 }}>{f}</div>
              <div style={{ display: 'grid', gap: 6 }}>
                {qs[f].map((q, i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(120px, 1fr) minmax(0, 2.2fr) auto', gap: 6, alignItems: 'center' }}>
                    <input className="dp-input" value={q[0]} onChange={(e) => edit(f, i, 0, e.target.value)} placeholder="Type" style={{ width: '100%', boxSizing: 'border-box' }} />
                    <input className="dp-input" value={q[1]} onChange={(e) => edit(f, i, 1, e.target.value)} placeholder="Optimal conditions (description)" style={{ width: '100%', boxSizing: 'border-box' }} />
                    <div style={{ display: 'flex' }}>
                      <button type="button" style={iconBtn} disabled={i === 0} onClick={() => move(f, i, -1)} aria-label="Move up"><ArrowUp size={15} /></button>
                      <button type="button" style={iconBtn} disabled={i === qs[f].length - 1} onClick={() => move(f, i, 1)} aria-label="Move down"><ArrowDown size={15} /></button>
                      <button type="button" style={iconBtn} onClick={() => setList(f, qs[f].filter((_, j) => j !== i))} aria-label="Remove"><X size={15} /></button>
                    </div>
                  </div>
                ))}
                <button type="button" className="dp-btn" onClick={() => setList(f, [...qs[f], ['', '']])} style={{ justifySelf: 'start' }}><Plus size={15} /> Add question</button>
              </div>
            </section>
          ))}
          {err && <div style={{ color: 'var(--dp-danger)', fontSize: 14 }}>{err}</div>}
        </div>
      )}
    </Modal>
  );
}
