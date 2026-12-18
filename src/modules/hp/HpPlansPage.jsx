import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, CalendarDays, Pencil, Check, UserPlus } from 'lucide-react';
import { styles } from '../../lib/uiStyles';
import { supabase } from '../../supabaseClient';
import YtpGrid, { YtpLegend } from './YtpGrid';
import WeeklyCheck from './WeeklyCheck';
import FitnessTests from './FitnessTests';
import TestsPanel from './TestsPanel';
import WeightPanel, { WeightChip, todayIso } from './WeightPanel';
import CompetitionsPanel from './CompetitionsPanel';
import TaperChecklists from './TaperChecklists';
import AnalysisPanel, { AthleteAnalyses } from './AnalysisPanel';
import AddAthleteModal from './AddAthleteModal';
import { keyCompetitions, loadWeights, weightStatus } from './hpWeight';
import { AREAS, CODE_LABELS, currentWeekNo, loadOverview, loadPlan, nextEvent, shortDate, swapRows } from './ytpData';
import { AddRowEditor, CellEditor, EventsEditor, NumbersEditor, PhaseEditor, RowEditor } from './YtpEditors';
import { HP_ORANGE, PHASE_STYLE } from './ytpTheme';

const NO_PLAN = { weeks: [], events: [], rows: [] };

function weeksAway(n) {
  if (n === 0) return 'this week';
  if (n === 1) return 'next week';
  return `in ${n} weeks`;
}

function PhaseChip({ phase }) {
  const s = PHASE_STYLE[phase];
  if (!s) return null;
  return (
    <span style={{ background: s.bg, color: s.fg, borderRadius: 999, padding: '2px 9px', fontSize: 12, fontWeight: 600 }}>
      {phase}
    </span>
  );
}

export default function HpPlansPage() {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [tab, setTab] = useState('athletes');
  const [adding, setAdding] = useState(false);

  const [weights, setWeights] = useState([]);
  const reloadOverview = () => loadOverview().then((o) => {
    setOverview(o);
    return loadWeights(o.athletes.map((a) => a.id)).then(setWeights);
  }).catch((e) => setError(e.message || String(e)));
  useEffect(() => { reloadOverview(); }, []);

  const season = overview?.season;
  const nowWeek = season ? currentWeekNo(season.start_date, season.weeks) : null;
  const selected = overview?.athletes.find((a) => a.id === selectedId) || null;

  return (
    <div>
      {error && <div style={{ ...styles.card, padding: 16, color: 'var(--dp-danger)', marginBottom: 14 }}>Couldn't load HP plans: {error}</div>}
      {!overview && !error && <div style={{ color: 'var(--dp-ink-soft)' }}>Loading...</div>}
      {overview && !selected && (
        <>
          <div style={styles.header}>
            <div>
              <h1 style={styles.title}>HP Plans</h1>
              <p style={styles.subtitle}>
                {season ? `Season ${season.name}` : 'No season yet'}
                {nowWeek ? ` · Week ${nowWeek} of ${season.weeks}` : ''}
              </p>
            </div>
            {tab === 'athletes' && (
              <button type="button" className="dp-btn dp-btn-primary" onClick={() => setAdding(true)}
                style={{ background: HP_ORANGE, borderColor: HP_ORANGE, color: 'var(--dp-paper)' }}>
                <UserPlus size={16} /> Add athlete
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 4, marginBottom: 16, borderBottom: '1px solid var(--dp-line)' }}>
            {[['athletes', 'Athletes'], ['weekly', 'Weekly Check'], ['tests', 'Fitness Tests'], ['taper', 'Taper'], ['analysis', 'Analysis']].map(([id, l]) => (
              <button key={id} type="button" onClick={() => setTab(id)} style={{
                all: 'unset', cursor: 'pointer', padding: '8px 14px', fontSize: 14, fontWeight: tab === id ? 600 : 400,
                color: tab === id ? 'var(--dp-ink)' : 'var(--dp-ink-soft)', borderBottom: `2px solid ${tab === id ? HP_ORANGE : 'transparent'}`, marginBottom: -1,
              }}>{l}</button>
            ))}
          </div>
          {tab === 'athletes' && <AthleteList overview={overview} weights={weights} nowWeek={nowWeek} onOpen={setSelectedId} />}
          {tab === 'weekly' && season && <WeeklyCheck overview={overview} nowWeek={nowWeek} />}
          {tab === 'tests' && <FitnessTests />}
          {tab === 'taper' && <TaperChecklists overview={overview} nowWeek={nowWeek} />}
          {tab === 'analysis' && <AnalysisPanel athletes={overview.athletes} />}
        </>
      )}
      {adding && overview && (
        <AddAthleteModal athletes={overview.athletes} season={season} onClose={() => setAdding(false)}
          onAdded={(id) => { setAdding(false); reloadOverview().then(() => setSelectedId(id)); }} />
      )}
      {overview && selected && (
        <AthletePlan athlete={selected} season={season} nowWeek={nowWeek} onAthleteChanged={reloadOverview}
          onBack={() => { setSelectedId(null); reloadOverview(); }} />
      )}
    </div>
  );
}

const TIERS = [['hp', 'HP'], ['national', 'National']];

function AthleteList({ overview, weights, nowWeek, onOpen }) {
  const { athletes } = overview;
  if (!athletes.length) return <div style={{ ...styles.card, padding: 16, color: 'var(--dp-ink-soft)' }}>No athletes yet.</div>;
  return (
    <div style={{ display: 'grid', gap: 22 }}>
      {TIERS.map(([tier, label]) => {
        const group = athletes.filter((a) => (a.tier || 'hp') === tier);
        if (!group.length) return null;
        return (
          <section key={tier}>
            <h2 style={{ fontSize: 15, fontWeight: 600, margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 8 }}>
              {label} <span style={{ fontSize: 13, fontWeight: 400, color: 'var(--dp-ink-faint)' }}>{group.length}</span>
            </h2>
            <AthleteCards athletes={group} weights={weights} nowWeek={nowWeek} onOpen={onOpen} />
          </section>
        );
      })}
    </div>
  );
}

function AthleteCards({ athletes, weights, nowWeek, onOpen }) {
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
        {athletes.map((a) => {
          const week = a.weeks.find((w) => w.week_no === nowWeek);
          const next = nextEvent(a.events, nowWeek);
          const mine = weights.filter((w) => w.athlete_id === a.id);
          const ws = a.weight_limit && mine.length
            ? weightStatus(mine, keyCompetitions(a.events, a.weeks.map((w) => ({ ...w, week_start: weekStartOf(a, w.week_no) }))), Number(a.weight_limit), todayIso())
            : null;
          return (
            <button
              key={a.id}
              type="button"
              onClick={() => onOpen(a.id)}
              style={{
                ...styles.card, padding: '16px 16px 14px', textAlign: 'left', cursor: 'pointer',
                fontFamily: 'inherit', borderTop: `3px solid ${(a.tier || 'hp') === 'hp' ? HP_ORANGE : 'var(--dp-info)'}`, display: 'flex', flexDirection: 'column', gap: 10,
              }}
            >
              <div>
                <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--dp-ink)' }}>{a.display_name}</div>
                <div style={{ fontSize: 13, color: 'var(--dp-ink-soft)', marginTop: 2 }}>
                  {[a.category, a.level].filter(Boolean).join(' · ')}
                </div>
              </div>
              {a.plan && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--dp-ink-soft)' }}>
                {nowWeek ? <>Week {nowWeek} <PhaseChip phase={week?.phase} /></> : 'Outside the season'}
              </div>
              )}
              {a.plan && <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--dp-ink-soft)' }}>
                <CalendarDays size={15} strokeWidth={1.75} color={HP_ORANGE} />
                {next ? (
                  <span>
                    <b style={{ fontWeight: 600 }}>{next.name}</b>
                    {next.tentative ? ' (tentative)' : ''} · {weeksAway(next.week_no - nowWeek)}
                  </span>
                ) : 'No upcoming events'}
              </div>}
              {ws?.latest && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--dp-ink-soft)' }}>
                  Weight <b>{Number(ws.latest.weight_kg)} kg</b>
                  <span style={{ color: 'var(--dp-ink-faint)' }}>/ {Number(a.weight_limit)}</span>
                  <WeightChip result={ws} />
                </div>
              )}
              {!a.plan && <div style={{ fontSize: 12, color: 'var(--dp-ink-faint)' }}>No YTP</div>}
            </button>
          );
        })}
      </div>
    </>
  );
}

// Overview weeks carry only week_no + phase; the Monday comes from the season start.
function weekStartOf(athlete, weekNo) {
  const start = athlete.seasonStart;
  if (!start) return null;
  const [y, m, d] = start.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d) + (weekNo - 1) * 7 * 86400000);
  return t.toISOString().slice(0, 10);
}

function AthletePlan({ athlete, season, nowWeek, onBack, onAthleteChanged }) {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState('');
  const [selectedWeek, setSelectedWeek] = useState(nowWeek || 1);
  const [editMode, setEditMode] = useState(false);
  const [view, setView] = useState(athlete.plan ? 'plan' : 'tests');
  const [editing, setEditing] = useState(null); // { type, payload }

  const planId = athlete.plan?.id;
  const shownPlan = planId ? plan : NO_PLAN;
  const setTier = async (tier) => {
    const { error: e } = await supabase.from('hp_athletes').update({ tier }).eq('id', athlete.id);
    if (e) setError(e.message); else onAthleteChanged();
  };
  const reload = () => (planId ? loadPlan(planId).then(setPlan).catch((e) => setError(e.message || String(e))) : Promise.resolve());
  useEffect(() => {
    setPlan(null);
    reload();
  }, [planId]);

  const close = () => setEditing(null);
  const saved = () => { setEditing(null); reload(); };

  return (
    <>
      <button type="button" className="dp-btn" onClick={onBack} style={{ marginBottom: 12 }}>
        <ChevronLeft size={16} /> All athletes
      </button>
      <div style={styles.header}>
        <div>
          <h1 style={styles.title}>{athlete.display_name}</h1>
          <p style={styles.subtitle}>
            {[athlete.category, athlete.level, season && `Season ${season.name}`].filter(Boolean).join(' · ')}
          </p>
          <select className="dp-select" value={athlete.tier || 'hp'} onChange={(e) => setTier(e.target.value)} aria-label="Group" style={{ marginTop: 6 }}>
            {TIERS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}
          </select>
        </div>
        {plan && view === 'plan' && (
          <button
            type="button"
            className={`dp-btn${editMode ? ' dp-btn-primary' : ''}`}
            onClick={() => setEditMode(!editMode)}
            style={editMode ? { background: HP_ORANGE, borderColor: HP_ORANGE, color: 'var(--dp-paper)' } : undefined}
          >
            {editMode ? <><Check size={16} /> Done</> : <><Pencil size={15} /> Edit</>}
          </button>
        )}
      </div>
      <div style={{ display: 'flex', gap: 4, marginBottom: 14, borderBottom: '1px solid var(--dp-line)' }}>
        {[...(planId ? [['plan', 'Plan']] : []), ['tests', 'Tests'], ['weight', 'Weight'], ['comps', 'Competitions'], ['analysis', 'Analysis']].map(([id, l]) => (
          <button key={id} type="button" onClick={() => { setView(id); setEditMode(false); }} style={{
            all: 'unset', cursor: 'pointer', padding: '8px 14px', fontSize: 14, fontWeight: view === id ? 600 : 400,
            color: view === id ? 'var(--dp-ink)' : 'var(--dp-ink-soft)', borderBottom: `2px solid ${view === id ? HP_ORANGE : 'transparent'}`, marginBottom: -1,
          }}>{l}</button>
        ))}
      </div>
      {view === 'tests' && <TestsPanel studentId={athlete.student_id} />}
      {view === 'analysis' && <AthleteAnalyses athlete={athlete} />}
      {view === 'comps' && (shownPlan
        ? <CompetitionsPanel athlete={athlete} plan={shownPlan} />
        : <div style={{ color: 'var(--dp-ink-soft)' }}>Loading...</div>)}
      {view === 'weight' && (shownPlan
        ? <WeightPanel athlete={athlete} plan={shownPlan} onAthleteChanged={onAthleteChanged} />
        : <div style={{ color: 'var(--dp-ink-soft)' }}>Loading...</div>)}
      {view === 'plan' && editMode && (
        <div style={{ background: 'var(--hp-orange-tint)', border: `1px solid ${HP_ORANGE}`, borderRadius: 8, padding: '9px 12px', fontSize: 13, color: 'var(--hp-stage-d-text)', marginBottom: 12 }}>
          Edit mode — tap any cell, phase, event, number or row name to change it. Changes save right away.
        </div>
      )}
      {error && <div style={{ ...styles.card, padding: 16, color: 'var(--dp-danger)' }}>Couldn't load the plan: {error}</div>}
      {view === 'plan' && !planId && <div style={{ ...styles.card, padding: 16, color: 'var(--dp-ink-soft)' }}>No YTP for this season.</div>}
      {view === 'plan' && planId && !plan && !error && <div style={{ color: 'var(--dp-ink-soft)' }}>Loading...</div>}
      {view === 'plan' && plan && (
        <>
          <WeekSummary plan={plan} weekNo={selectedWeek} nowWeek={nowWeek} />
          <YtpGrid
            plan={plan} nowWeek={nowWeek} selectedWeek={selectedWeek} onSelectWeek={setSelectedWeek}
            editMode={editMode} onEdit={(type, payload) => setEditing({ type, payload })}
          />
          {editing && <PlanEditor plan={plan} planId={planId} editing={editing} onClose={close} onSaved={saved} />}
          <p style={{ fontSize: 12, color: 'var(--dp-ink-faint)', margin: '8px 2px 0' }}>
            Swipe sideways to see the whole season. Tap a week number to see that week above.
          </p>
          <YtpLegend />
        </>
      )}
    </>
  );
}

function WeekSummary({ plan, weekNo, nowWeek }) {
  const week = plan.weeks.find((w) => w.week_no === weekNo);
  const events = plan.events.filter((e) => e.week_no === weekNo);
  const focus = useMemo(
    () => AREAS.map((a) => ({
      ...a,
      items: plan.rows
        .filter((r) => r.area === a.id && r.cells[weekNo])
        .map((r) => (a.id === 'mental' ? r.name : `${r.name} (${CODE_LABELS[r.cells[weekNo]]})`)),
    })).filter((a) => a.items.length),
    [plan, weekNo],
  );
  if (!week) return null;
  const pct = (v) => (v == null ? '–' : `${Number(v)}%`);

  return (
    <div style={{ ...styles.card, padding: '14px 16px', marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 16, fontWeight: 600 }}>
          Week {weekNo} · {shortDate(week.week_start)}
        </span>
        <PhaseChip phase={week.phase} />
        {weekNo === nowWeek && (
          <span style={{ fontSize: 12, fontWeight: 600, color: HP_ORANGE }}>This week</span>
        )}
        {events.map((e) => (
          <span key={e.id} style={{ fontSize: 13, color: 'var(--dp-ink-soft)' }}>
            · {e.name}{e.priority ? ` (${e.priority})` : ''}{e.tentative ? ' — tentative' : ''}
          </span>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 13, color: 'var(--dp-ink-soft)' }}>
        <span>Volume <b>{pct(week.volume_pct)}</b></span>
        <span>Intensity <b>{pct(week.intensity_pct)}</b></span>
        <span>Planned hours <b>{week.hours_planned == null ? '–' : Number(week.hours_planned)}</b></span>
        <span style={{ color: 'var(--dp-ink-faint)' }}>
          Physical {pct(week.physical_pct)} · Technique {pct(week.technique_pct)} · Tactical {pct(week.tactical_pct)} · Mental {pct(week.mental_pct)}
        </span>
      </div>
      {focus.length > 0 ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 8 }}>
          {focus.map((a) => (
            <div key={a.id} style={{ fontSize: 13 }}>
              <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--dp-ink-faint)', marginBottom: 2 }}>{a.label}</div>
              {a.items.join(', ')}
            </div>
          ))}
        </div>
      ) : (
        <div style={{ fontSize: 13, color: 'var(--dp-ink-faint)' }}>No skills planned this week.</div>
      )}
    </div>
  );
}

function PlanEditor({ plan, planId, editing, onClose, onSaved }) {
  const { type, payload } = editing;
  const common = { weeks: plan.weeks, onClose, onSaved };
  if (type === 'cell') return <CellEditor row={payload.row} weekNo={payload.weekNo} {...common} />;
  if (type === 'phase') return <PhaseEditor planId={planId} weekNo={payload} {...common} />;
  if (type === 'numbers') return <NumbersEditor planId={planId} week={payload} {...common} />;
  if (type === 'events') return <EventsEditor planId={planId} weekNo={payload} events={plan.events} {...common} />;
  if (type === 'row') {
    const same = plan.rows.filter((r) => r.area === payload.area);
    const i = same.findIndex((r) => r.id === payload.id);
    return (
      <RowEditor
        row={payload} canUp={i > 0} canDown={i < same.length - 1}
        onMove={(dir) => swapRows(payload, same[i + dir])}
        onClose={onClose} onSaved={onSaved}
      />
    );
  }
  if (type === 'addRow') {
    const area = AREAS.find((a) => a.id === payload);
    return (
      <AddRowEditor
        planId={planId} area={payload} areaLabel={area.label}
        nextSort={Math.max(0, ...plan.rows.map((r) => r.sort)) + 1}
        existing={plan.rows.filter((r) => r.area === payload).map((r) => r.name)}
        onClose={onClose} onSaved={onSaved}
      />
    );
  }
  return null;
}
