import React, { useEffect, useMemo, useState } from 'react';
import Modal from '../../components/Modal';
import { supabase } from '../../supabaseClient';
import { HP_ORANGE } from './ytpTheme';

// HP Plans → Athletes → Add athlete. Picks a student, sets category/level and starts their YTP
// (a copy of a teammate's plan, or blank). The work happens in add_hp_athlete() in one go.

const lbl = { fontSize: 13, color: 'var(--dp-ink-soft)', marginBottom: 4, display: 'block' };
const full = { width: '100%', boxSizing: 'border-box' };

export default function AddAthleteModal({ athletes, season, onClose, onAdded }) {
  const [students, setStudents] = useState(null);
  const [search, setSearch] = useState('');
  const [studentId, setStudentId] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [level, setLevel] = useState('');
  const [tier, setTier] = useState('hp');
  const withPlans = athletes.filter((a) => a.plan);
  const [planMode, setPlanMode] = useState(withPlans.length ? 'copy' : 'blank');
  const pickTier = (t) => {
    setTier(t);
    setPlanMode(t === 'national' ? 'none' : withPlans.length ? 'copy' : 'blank');
  };
  const [copyFrom, setCopyFrom] = useState(withPlans[0]?.plan.id || '');
  const [copyMarks, setCopyMarks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    supabase.from('students').select('id, name, class_name, status').neq('status', 'withdrawn').order('name')
      .then(({ data, error }) => (error ? setErr(error.message) : setStudents(data || [])));
  }, []);

  const inHp = useMemo(() => new Set(athletes.map((a) => a.student_id).filter(Boolean)), [athletes]);
  const shown = (students || []).filter((s) => !inHp.has(s.id) && s.name.toLowerCase().includes(search.trim().toLowerCase()));

  const pick = (s) => {
    setStudentId(s.id);
    setName(s.name);
  };

  const save = async () => {
    setErr('');
    if (!studentId) { setErr('Pick a student.'); return; }
    if (!name.trim()) { setErr('Enter a name.'); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc('add_hp_athlete', {
      p_student_id: studentId, p_name: name.trim(), p_category: category, p_level: level,
      p_tier: tier, p_plan_mode: season ? planMode : 'none',
      p_copy_from_plan: season && planMode === 'copy' ? copyFrom || null : null,
      p_copy_marks: planMode === 'copy' && copyMarks,
    });
    if (error) { setErr(error.message); setBusy(false); return; }
    onAdded(data);
  };

  return (
    <Modal title="Add athlete" onClose={onClose} maxWidth={560} footer={(
      <>
        <button type="button" className="dp-btn" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="dp-btn dp-btn-primary" onClick={save} disabled={busy || !studentId}
          style={{ background: HP_ORANGE, borderColor: HP_ORANGE }}>{busy ? 'Adding...' : 'Add athlete'}</button>
      </>
    )}>
      <div style={{ display: 'grid', gap: 14 }}>
        <div>
          <span style={lbl}>Student</span>
          <input className="dp-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search students" style={full} />
          <div style={{ border: '1px solid var(--dp-line)', borderRadius: 8, marginTop: 6, maxHeight: 200, overflowY: 'auto' }}>
            {!students && <div style={{ padding: 10, fontSize: 14, color: 'var(--dp-ink-soft)' }}>Loading...</div>}
            {students && !shown.length && <div style={{ padding: 10, fontSize: 14, color: 'var(--dp-ink-soft)' }}>No students match.</div>}
            {shown.map((s) => {
              const on = s.id === studentId;
              return (
                <button key={s.id} type="button" onClick={() => pick(s)} style={{
                  all: 'unset', boxSizing: 'border-box', width: '100%', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: 8,
                  padding: '8px 10px', fontSize: 14, background: on ? 'var(--hp-orange-tint)' : 'transparent', borderBottom: '1px solid var(--dp-line)',
                }}>
                  <span style={{ fontWeight: on ? 600 : 400 }}>{s.name}</span>
                  <span style={{ color: 'var(--dp-ink-faint)', fontSize: 13 }}>{s.class_name || ''}</span>
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)', marginTop: 4 }}>Students already on the list and withdrawn students aren't listed.</div>
        </div>

        <div>
          <span style={lbl}>Group</span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {[['hp', 'HP', 'High Performance class'], ['national', 'National', 'Not in HP — black belts going to Nationals']].map(([id, t, d]) => {
              const on = tier === id;
              return (
                <button key={id} type="button" onClick={() => pickTier(id)} style={{
                  all: 'unset', boxSizing: 'border-box', cursor: 'pointer', borderRadius: 8, padding: '9px 11px',
                  border: `1.5px solid ${on ? HP_ORANGE : 'var(--dp-line)'}`, background: on ? 'var(--hp-orange-tint)' : 'var(--dp-paper)',
                }}>
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{t}</div>
                  <div style={{ fontSize: 12, color: 'var(--dp-ink-soft)' }}>{d}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <label><span style={lbl}>Name shown</span><input className="dp-input" value={name} onChange={(e) => setName(e.target.value)} style={full} /></label>
          <label><span style={lbl}>Category</span><input className="dp-input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Junior Male -49kg" style={full} /></label>
          <label>
            <span style={lbl}>Level</span>
            <input className="dp-input" list="hp-levels" value={level} onChange={(e) => setLevel(e.target.value)} placeholder="National" style={full} />
            <datalist id="hp-levels"><option value="National" /><option value="Provincial" /><option value="Club" /></datalist>
          </label>
        </div>
        <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)', marginTop: -8 }}>A weight like "-49kg" in the category sets the weight limit for weight tracking.</div>

        {season ? (
          <div>
            <span style={lbl}>YTP for season {season.name}</span>
            <div style={{ display: 'grid', gap: 8 }}>
              {withPlans.length > 0 && (
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, flexWrap: 'wrap' }}>
                  <input type="radio" checked={planMode === 'copy'} onChange={() => setPlanMode('copy')} />
                  Copy plan from
                  <select className="dp-select" value={copyFrom} onChange={(e) => { setCopyFrom(e.target.value); setPlanMode('copy'); }}>
                    {withPlans.map((a) => <option key={a.id} value={a.plan.id}>{a.display_name}</option>)}
                  </select>
                </label>
              )}
              {planMode === 'copy' && (
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: 'var(--dp-ink-soft)', marginLeft: 24 }}>
                  <input type="checkbox" checked={copyMarks} onChange={(e) => setCopyMarks(e.target.checked)} />
                  Also copy the weekly I / D / C / R / M / X marks
                </label>
              )}
              {planMode === 'copy' && (
                <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)', marginLeft: 24 }}>Copies phases, %, hours, events and training rows. You can change everything after.</div>
              )}
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
                <input type="radio" checked={planMode === 'blank'} onChange={() => setPlanMode('blank')} />
                Start with a blank plan
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
                <input type="radio" checked={planMode === 'none'} onChange={() => setPlanMode('none')} />
                No YTP
              </label>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 13, color: 'var(--dp-ink-soft)' }}>There's no YTP season yet, so the athlete is added without a plan.</div>
        )}

        {err && <div style={{ color: 'var(--dp-danger)', fontSize: 14 }}>{err}</div>}
      </div>
    </Modal>
  );
}
