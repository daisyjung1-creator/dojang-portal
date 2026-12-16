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
const gapRow = (factor, type = '', optimal = '', fixed = false) => ({ factor, type, optimal, fixed, self: null, opp1: null, opp2: null, notes: '' });

// Set questions: athletes only score these. Tactics and Technique stay open (athletes write their own).
export const DEFAULT_GAP_QUESTIONS = {
  Logistics: [
    ['Competition', 'Is there the right # of events?'],
    ['Training', 'Are they training the right amount?'],
    ['Competition Ratio', 'Training hours : # of matches per year'],
    ['Recovery', 'Enough sleep, rest days and good food around training and competition?'],
    ['Weight', 'Do they make weight easily, without a last-minute cut?'],
  ],
  Mental: [
    ['Focus', 'Eye contact with the opponent; stays on task between points'],
    ['Confidence', 'Steps on the mat expecting to win; willing to attack first'],
    ['Composure', 'Stays calm when behind on points or after a bad call'],
    ['Fighting Spirit', 'Keeps fighting hard in round 3; comes back after losing a round'],
    ['Pre-match Routine', 'Same warm-up and mindset routine before every match'],
    ['Coachability', 'Listens to the corner and uses the advice in the next round'],
  ],
  Physical: [
    ['Cardio', 'Do they look tired during a match?'],
    ['Speed', 'Fast kicks and quick reactions'],
    ['Power', 'Kicks hit hard enough to score on the sensors'],
    ['Footwork / Agility', 'Quick steps in and out; changes direction easily'],
    ['Flexibility', 'Kicks to the head easily from either leg'],
    ['Strength', 'Holds position in the clinch; does not get pushed out'],
    ['Balance', 'Stays balanced after kicking; does not fall'],
  ],
};
export const FIXED_FACTORS = ['Logistics', 'Mental', 'Physical'];
export const isFixedFactor = (f) => FIXED_FACTORS.includes(f);

// "Unknown" score: the athlete doesn't know (common in Logistics). Not counted in averages.
export const UNKNOWN = 'unknown';
export const isNum = (v) => typeof v === 'number';

// Questions saved by the coach ({ Logistics: [[type, description], ...], ... }), falling back to the built-in set.
export function normalizeQuestions(v) {
  const out = {};
  FIXED_FACTORS.forEach((f) => {
    const list = Array.isArray(v?.[f]) ? v[f] : DEFAULT_GAP_QUESTIONS[f];
    out[f] = list.map((q) => [String(q?.[0] ?? '').trim(), String(q?.[1] ?? '').trim()]).filter(([t]) => t);
  });
  return out;
}

export const emptyGap = (questions = DEFAULT_GAP_QUESTIONS) => ({
  rows: [
    ...Object.entries(normalizeQuestions(questions)).flatMap(([f, qs]) => qs.map(([t, o]) => gapRow(f, t, o, true))),
    ...['Tactics', 'Technique'].flatMap((f) => [gapRow(f), gapRow(f)]),
  ],
  notes: '',
});
export const newGapRow = gapRow;

// ---- SWOT ----
// [key, label, side, question, examples by discipline]
export const SWOT_BOXES = [
  ['s', 'Strengths', 'internal', 'What am I good at — in matches, in training, and as a person?', {
    sparring: 'e.g. fast front leg, good cardio, never miss practice, work hard even when tired, good teammate, eat and sleep well',
    poomsae: 'e.g. strong stances, good balance, practise at home, focused in class, patient, take feedback well',
  }],
  ['w', 'Weaknesses', 'internal', 'What do I need to work on — in matches, in training, and in my habits?', {
    sparring: 'e.g. drop my guard after kicking, give up when behind, late to class, skip stretching, too much screen time before bed',
    poomsae: 'e.g. wobble on one leg, rush the tempo, nervous in front of judges, don\'t practise at home, forget to warm up',
  }],
  ['o', 'Opportunities', 'external', 'What around me can help me get better?', {
    sparring: 'e.g. a training camp, new sparring partners, coaches who give extra help, supportive family, a gym near home, a tournament to practise at',
    poomsae: 'e.g. a seminar with a poomsae coach, strong teammates to train with, extra open-mat time, family who drives me, a local tournament',
  }],
  ['t', 'Threats', 'external', 'What around me could get in my way?', {
    sparring: 'e.g. tough opponents in my division, exams and homework, other sports or activities, long drives, injuries, moving up a weight class',
    poomsae: 'e.g. strong athletes in my division, new rules or new poomsae, exams and homework, busy family schedule, little practice space',
  }],
];

export const SWOT_SIDES = {
  internal: { title: 'Internal — about ME', text: 'Things inside you that you can control and change: your skills, body, habits and mindset.' },
  external: { title: 'External — AROUND me', text: 'Things outside you that you can\'t control, but can plan for: opponents, events, coaches, rules, school and life.' },
};
export const emptySwot = () => ({ s: '', w: '', o: '', t: '' });

export const emptyData = (kind, gapQuestions) => (kind === 'poomsae_player' ? emptyPoomsae() : kind === 'sparring_gap' ? emptyGap(gapQuestions) : emptySwot());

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
    const rs = rows.filter((r) => r.factor === id && [r.self, r.opp1, r.opp2].some(isNum));
    const avg = (k) => {
      const v = rs.map((r) => r[k]).filter(isNum);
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

export const loadGapQuestions = () =>
  supabase.rpc('public_hp_gap_questions').then(({ data }) => normalizeQuestions(data)).catch(() => normalizeQuestions(null));
export const saveGapQuestions = (q) =>
  must(supabase.from('hp_settings').upsert({ key: 'gap_questions', value: normalizeQuestions(q), updated_at: new Date().toISOString() }));

export const loadAnalyses = () =>
  must(supabase.from('hp_analyses').select('*').neq('status', 'rejected').order('submitted_at', { ascending: false }));
export const loadAthleteAnalyses = (athleteId) =>
  must(supabase.from('hp_analyses').select('*').eq('athlete_id', athleteId).eq('status', 'approved').order('submitted_at', { ascending: false }));
export const saveAnalysis = (id, patch) => must(supabase.from('hp_analyses').update(patch).eq('id', id));
export const deleteAnalysis = (id) => must(supabase.from('hp_analyses').delete().eq('id', id));

export const shortDay = (ts) => new Date(ts).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' });
