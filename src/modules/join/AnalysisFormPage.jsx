import React, { useEffect, useState } from 'react';
import { Check, ChevronLeft } from 'lucide-react';
import { SCHOOL } from '../../lib/agreement';
import { Page, Section, In, C, box, btn, linkBtn } from './JoinPage';
import { AnalysisBody } from '../hp/AnalysisForms';
import { FORMS, emptyData, loadGapQuestions, missingParts, submitAnalysis } from '../hp/analysisData';

// Public HP self-analysis form (no login): /analysis
// One shared link for all HP athletes. The athlete types their name, picks a form,
// fills it and sends it. Nothing is shown to the public; the coach reviews each
// submission in HP Plans → Analysis before it goes on the athlete's profile.

export default function AnalysisFormPage() {
  const [name, setName] = useState('');
  const [form, setForm] = useState(null); // one of FORMS
  const [opp1, setOpp1] = useState('');
  const [opp2, setOpp2] = useState('');
  const [data, setData] = useState(null);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [trap, setTrap] = useState('');
  const [gapQuestions, setGapQuestions] = useState(null);

  useEffect(() => {
    document.title = `Athlete Analysis · ${SCHOOL.name}`;
    loadGapQuestions().then(setGapQuestions);
  }, []);

  const pick = (f) => {
    setForm(f);
    setData(emptyData(f.kind, gapQuestions));
    setTried(false);
    setError('');
    window.scrollTo(0, 0);
  };
  const backToList = () => {
    setForm(null);
    setData(null);
    setOpp1('');
    setOpp2('');
    setDone(false);
  };

  const needsOpponents = form && form.kind !== 'swot';
  const missing = form ? [
    ...(name.trim().length < 2 ? ['your name'] : []),
    ...(needsOpponents && !opp1.trim() ? ['Opponent 1 name'] : []),
    ...(needsOpponents && !opp2.trim() ? ['Opponent 2 name'] : []),
    ...missingParts(form.kind, data),
  ] : [];

  const send = async () => {
    setTried(true);
    setError('');
    if (missing.length) return;
    if (trap) { setDone(true); return; }
    setSaving(true);
    try {
      await submitAnalysis({ name: name.trim(), kind: form.kind, discipline: form.discipline, opponent1: needsOpponents ? opp1 : null, opponent2: needsOpponents ? opp2 : null, data });
      setDone(true);
      window.scrollTo(0, 0);
    } catch (e) {
      setError(e.message || 'Something went wrong. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  if (done) {
    return (
      <Page subtitle="HP Athlete Analysis">
        <div style={{ ...box, textAlign: 'center', padding: '32px 20px' }}>
          <div style={{ width: 52, height: 52, borderRadius: 999, background: C.green, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Check size={28} /></div>
          <h2 style={{ fontSize: 22, margin: '14px 0 6px' }}>Sent! Great work, {name.trim().split(' ')[0]}.</h2>
          <p style={{ color: C.soft, margin: '0 0 20px', fontSize: 15, lineHeight: 1.5 }}>Master Daisy will review your {form.title} and talk it through with you.</p>
          <button type="button" onClick={backToList} style={{ ...btn, background: C.ink, color: '#fff', borderColor: C.ink }}>Fill another form</button>
        </div>
      </Page>
    );
  }

  if (!form) {
    return (
      <Page subtitle="HP Athlete Analysis">
        <Section n={1} title="Your name">
          <In label="First and last name" req value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </Section>
        <Section n={2} title="Pick a form">
          <div style={{ display: 'grid', gap: 10 }}>
            {FORMS.map((f) => (
              <button key={`${f.kind}-${f.discipline}`} type="button" onClick={() => pick(f)} style={{
                ...box, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: C.ink, borderLeft: '4px solid var(--dp-hp-orange)',
              }}>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{f.title}</div>
                <div style={{ fontSize: 14, color: C.soft, marginTop: 3 }}>{f.blurb}</div>
              </button>
            ))}
          </div>
        </Section>
      </Page>
    );
  }

  let n = 1;
  return (
    <Page subtitle={form.title}>
      <button type="button" onClick={backToList} style={{ ...linkBtn, display: 'inline-flex', alignItems: 'center', gap: 4, marginBottom: 16, textDecoration: 'none' }}>
        <ChevronLeft size={16} /> All forms
      </button>
      <h1 style={{ fontSize: 24, margin: '0 0 18px', fontFamily: 'var(--dp-font-display)' }}>{form.title}</h1>

      <Section n={n++} title={needsOpponents ? 'Who are you comparing?' : 'Your name'}>
        <div style={{ display: 'grid', gap: 10 }}>
          <In label="Your name" req value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          {needsOpponents && (
            <>
              <In label="Opponent 1" req value={opp1} onChange={(e) => setOpp1(e.target.value)} placeholder="Name (and club)" />
              <In label="Opponent 2" req value={opp2} onChange={(e) => setOpp2(e.target.value)} placeholder="Name (and club)" />
            </>
          )}
        </div>
      </Section>

      <Section n={n++} title={form.kind === 'poomsae_player' ? 'Score each quality from 1 to 10' : form.kind === 'sparring_gap' ? 'Fill in each factor' : 'Fill in all four boxes'}>
        <AnalysisBody kind={form.kind} discipline={form.discipline} data={data} onChange={setData} opp1={opp1.trim()} opp2={opp2.trim()} />
      </Section>

      <input value={trap} onChange={(e) => setTrap(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true"
        style={{ position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0 }} name="website" />

      {tried && missing.length > 0 && (
        <div style={{ ...box, background: C.redSoft, borderColor: 'transparent', marginBottom: 12, fontSize: 15 }}>
          Still missing: {missing.join(', ')}.
        </div>
      )}
      {error && <div style={{ ...box, background: C.redSoft, borderColor: 'transparent', marginBottom: 12, fontSize: 15 }}>{error}</div>}
      <button type="button" onClick={send} disabled={saving} style={{ ...btn, width: '100%', background: C.red, color: '#fff', borderColor: C.red, fontWeight: 700, padding: '14px 16px' }}>
        {saving ? 'Sending...' : 'Send to Master Daisy'}
      </button>
    </Page>
  );
}
