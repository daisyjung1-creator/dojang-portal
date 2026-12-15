import { supabase } from '../../supabaseClient';

// HP self-analysis forms. Athletes fill them at /analysis; the coach reviews them in HP Plans → Analysis.

export const FORMS = [
  { kind: 'poomsae_player', discipline: 'poomsae', title: 'Poomsae Player Analysis', blurb: 'Score yourself and 2 opponents on 8 qualities (1–10).' },
  { kind: 'sparring_gap', discipline: 'sparring', title: 'Sparring Gap Analysis', blurb: 'Compare yourself with 2 opponents, factor by factor (0–6).' },
  { kind: 'swot', discipline: 'poomsae', title: 'SWOT · Poomsae', blurb: 'Strengths, Weaknesses, Opportunities, Threats.' },
  { kind: 'swot', discipline: 'sparring', title: 'SWOT · Sparring', blurb: 'Strengths, Weaknesses, Opportunities, Threats.' },
];
export const formTitle = (a) => FORMS.find((f) => f.kind === a.kind && f.discipline === a.discipline)?.title || a.kind;

// ---- Poomsae player analysis ----
export const POOMSAE_QUALITIES = [
  ['power', 'Power'], ['flexibility', 'Flexibility'], ['agility', 'Agility'], ['speed', 'Speed'],
  ['balance', 'Balance'], ['rhythm', 'Rhythm'], ['tempo', 'Tempo'], ['basic', 'Basic Technique'],
];
export const PLAYERS = [['self', 'Me'], ['opp1', 'Opponent 1'], ['opp2', 'Opponent 2']];
export const emptyPoomsae = () => ({
  scores: { self: {}, opp1: {}, opp2: {} },
  notes: '',
});

// ---- Sparring gap analysis (from the coach's Gap Analysis Excel template) ----
export const GAP_LEGEND = [
  [6, 'Well Above Expectation'], [5, 'Above Expectation'], [4, 'Slightly Above Expectation'],
  [3, 'Expected Performance'], [2, 'Slightly Below Expectation'], [1, 'Below Expectation'], [0, 'Poor'],
];
export const GAP_FACTORS = [
  { id: 'Logistics', example: { type: 'Competition', optimal: 'Is there the right # of events?' } },
  { id: 'Mental', example: { type: 'Ex: Focus', optimal: 'Eye contact with opponent' } },
  { id: 'Physical', example: { type: 'Ex: Cardio', optimal: 'Do they look tired during a match?' } },
  { id: 'Tactics', example: { type: 'Ex: Front leg cut', optimal: 'Is it effective? Does it score?' } },
  { id: 'Technique', example: { type: 'Ex: Back kick', optimal: 'Is it the right speed, timing and power for the division?' } },
];
const gapRow = (factor, type = '', optimal = '') => ({ factor, type, optimal, self: null, opp1: null, opp2: null, notes: '' });
export const emptyGap = () => ({
  rows: [
    gapRow('Logistics', 'Competition', 'Is there the right # of events?'),
    gapRow('Logistics', 'Training', 'Are they training the right amount?'),
    gapRow('Logistics', 'Competition Ratio', 'Training hours : # of matches per year'),
    ...['Mental', 'Physical', 'Tactics', 'Technique'].flatMap((f) => [gapRow(f), gapRow(f)]),
  ],
  notes: '',
});
export const newGapRow = gapRow;

// ---- SWOT ----
export const SWOT_BOXES = [
  ['s', 'Strengths', 'What do I do well? What do coaches say I am good at?'],
  ['w', 'Weaknesses', 'What do I need to improve? Where do I lose points?'],
  ['o', 'Opportunities', 'Upcoming events, camps, training partners, rule changes I can use.'],
  ['t', 'Threats', 'Opponents, injuries, weight, school, nerves — what could stop me?'],
];
export const emptySwot = () => ({ s: '', w: '', o: '', t: '' });

export const emptyData = (kind) => (kind === 'poomsae_player' ? emptyPoomsae() : kind === 'sparring_gap' ? emptyGap() : emptySwot());

// What still needs filling before the form can be sent (empty list = ready).
export function missingParts(kind, data) {
  const miss = [];
  if (kind === 'poomsae_player') {
    PLAYERS.forEach(([p, label]) => {
      const n = POOMSAE_QUALITIES.filter(([q]) => !data.scores?.[p]?.[q]).length;
      if (n) miss.push(`${label}: ${n} score${n > 1 ? 's' : ''}`);
    });
  } else if (kind === 'sparring_gap') {
    const used = (data.rows || []).filter((r) => r.type.trim());
    if (!used.length) miss.push('at least one factor');
    const unscored = used.filter((r) => r.self == null).length;
    if (unscored) miss.push(`your score on ${unscored} row${unscored > 1 ? 's' : ''}`);
  } else {
    SWOT_BOXES.forEach(([k, label]) => { if (!String(data[k] || '').trim()) miss.push(label); });
  }
  return miss;
}

// Rows the athlete left blank are dropped before saving.
export function cleanData(kind, data) {
  if (kind === 'sparring_gap') return { ...data, rows: data.rows.filter((r) => r.type.trim() || r.optimal.trim()) };
  return data;
}

export function gapAverages(rows) {
  return GAP_FACTORS.map(({ id }) => {
    const rs = rows.filter((r) => r.factor === id && [r.self, r.opp1, r.opp2].some((x) => x != null));
    const avg = (k) => {
      const v = rs.map((r) => r[k]).filter((x) => x != null);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    return { factor: id, self: avg('self'), opp1: avg('opp1'), opp2: avg('opp2'), count: rs.length };
  }).filter((f) => f.count);
}

// ---- Supabase ----
const must = (p) => p.then(({ data, error }) => { if (error) throw error; return data; });

export const submitAnalysis = ({ name, kind, discipline, opponent1, opponent2, data }) =>
  must(supabase.rpc('submit_hp_analysis', {
    p_name: name, p_kind: kind, p_discipline: discipline,
    p_opponent1: opponent1 || null, p_opponent2: opponent2 || null, p_data: cleanData(kind, data),
  }));

export const loadAnalyses = () =>
  must(supabase.from('hp_analyses').select('*').neq('status', 'rejected').order('submitted_at', { ascending: false }));
export const loadAthleteAnalyses = (athleteId) =>
  must(supabase.from('hp_analyses').select('*').eq('athlete_id', athleteId).eq('status', 'approved').order('submitted_at', { ascending: false }));
export const saveAnalysis = (id, patch) => must(supabase.from('hp_analyses').update(patch).eq('id', id));
export const deleteAnalysis = (id) => must(supabase.from('hp_analyses').delete().eq('id', id));

export const shortDay = (ts) => new Date(ts).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
