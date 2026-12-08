import { useEffect, useMemo, useRef, useState } from 'react';
import { Stage } from './components.jsx';
import Icon from './icons.jsx';
import { useChild } from './ctx.js';
import { continueRoutine, getAchievements, saveAvatar, stepEvent } from './api.js';
import { pickPhrase, wordsOf } from './phrases.js';
import { t } from './ui.js';

// Says the phrase once when the screen opens.
function useSay(trigger) {
  const c = useChild();
  const phrase = useMemo(() => pickPhrase(c.pack, trigger), [trigger]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (phrase) c.speakPhrase(phrase); }, [phrase]); // eslint-disable-line react-hooks/exhaustive-deps
  return phrase;
}

// What a "custom" answer means is read from its picture, so it works in every language.
const CUSTOM = { heart: 'liked_it', neutral: 'okay', sad: 'not_for_me', person: 'help', question: 'help', cross: 'okay' };

// ---------- 1. My Day: Now & Next ----------
export function MyDay() {
  const c = useChild();
  const phrase = useSay('routine_start');
  const [waiting, setWaiting] = useState(false);
  useEffect(() => { c.refreshToday(); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- Now / Next / Later up to date
  async function pick(w, method) {
    c.log(w.action, w, method);
    if (w.action === 'yes') {
      // continue where Maya stopped today (the step she is on, today's run), instead of starting again at step 1
      const { routine, run, index, today } = await continueRoutine();
      if (today) c.setToday(today);
      c.go('routine', { routine, run, index });
    } else if (w.action === 'dont_want') c.go('planb');
    else setWaiting(true); // "Not yet": no pressure, Nova just waits (calm)
  }
  return <Stage mood={waiting ? 'calm' : 'excited'} phrase={phrase} onPick={pick} />;
}

// ---------- 2. Visual routine player ----------
export function Routine({ routine, run, index = 0 }) {
  const c = useChild();
  const step = routine.steps[index];
  const total = routine.steps.length;
  const ui = t(c.lang);
  const intro = useSay(`step_start`);
  const [phrase, setPhrase] = useState(null);   // what Nova is saying now (a reaction or an idle offer)
  const [mood, setMood] = useState('happy');
  const idleOffers = useRef(0);

  useEffect(() => { setPhrase(null); setMood('happy'); idleOffers.current = 0; }, [index]);

  // Anti-nagging (phrase pack rules): wait before offering help, and offer at most N times per step.
  useEffect(() => {
    const { idle_seconds_before_offer: wait = 20, max_idle_offers_per_step: max = 2 } = c.pack.rules || {};
    const id = setInterval(() => {
      if (idleOffers.current >= max || !c.cueAllowed()) return;
      const p = pickPhrase(c.pack, 'idle_offer_help');
      if (p) { idleOffers.current += 1; setMood('kind'); setPhrase(p); c.speakPhrase(p); }
    }, wait * 1000);
    return () => clearInterval(id);
  }, [index, c.pack]); // eslint-disable-line react-hooks/exhaustive-deps

  function next() {
    if (index + 1 < total) c.go('routine', { routine, run, index: index + 1 });
    else c.go('finish', { run });
  }
  async function afterReaction(trigger, then) {
    const p = pickPhrase(c.pack, trigger);
    if (p) { setMood('happy'); setPhrase({ ...p, expected_words: [] }); c.speakPhrase(p); }
    setTimeout(then, p ? 1800 : 0);
  }
  async function pick(w, method) {
    const kind = w.action === 'custom' && w.picture === 'skip' ? 'skip' : w.action;
    if (kind === 'done') {
      c.log('done', w, method, step.id);
      if (run) stepEvent(run.id, step.id, 'done');
      afterReaction('step_done', next);
    } else if (kind === 'skip') {
      c.log('okay', w, method, step.id); // skipping is a choice, never a failure
      if (run) stepEvent(run.id, step.id, 'skip');
      afterReaction('skip', next);
    } else if (kind === 'help') {
      c.log('help', w, method, step.id);
      if (run) stepEvent(run.id, step.id, 'need_help');
      const p = pickPhrase(c.pack, 'need_help');
      if (p) { setMood('kind'); setPhrase(p); c.speakPhrase(p); }
    } else { // answering Nova's "Do you want help?" (or an idle offer)
      c.log(kind === 'yes' ? 'yes' : 'okay', w, method, step.id);
      setPhrase(null); setMood('happy');
    }
  }
  const current = phrase || intro;
  return (
    <Stage mood={mood} phrase={current} onPick={pick}>
      <div className="stepcard">
        <Icon name={step.symbol || 'star'} size={96} />
        <div><h2>{step.label}</h2><p>{ui.stepOf(index + 1, total)}</p></div>
        <div className="pips" aria-hidden="true">{routine.steps.map((s, i) => <i key={s.id} className={i < index ? 'done' : i === index ? 'now' : ''} />)}</div>
      </div>
    </Stage>
  );
}

export function Finish({ run }) {
  const c = useChild();
  const phrase = useSay('routine_finished');
  async function pick(w, method) {
    c.log(CUSTOM[w.picture] || 'okay', w, method);
    c.go('myday');
  }
  return <Stage mood="excited" phrase={phrase} onPick={pick} />;
}

// ---------- 3. Missions ----------
export function Missions() {
  const c = useChild();
  const phrase = useSay('mission_intro');
  const ui = t(c.lang);
  const item = [c.today?.now, c.today?.next, c.today?.later].find((i) => i?.kind === 'mission')
    || { id: 'demo-mission', kind: 'mission', label: 'Pack my bag', symbol: 'bag', plan_b: { label: 'Just pick your bag', symbol: 'bag' } };
  async function pick(w, method) {
    c.log(w.action, w, method);
    if (w.action === 'yes') c.go('routine', { routine: { steps: [{ id: item.id, label: item.label, symbol: item.symbol }] }, run: null, index: 0 });
    else if (w.action === 'dont_want') c.go('planb', { item });
    else c.go('myday');
  }
  return (
    <Stage mood="excited" phrase={phrase} onPick={pick}>
      <div className="stepcard"><Icon name={item.symbol || 'star'} size={96} /><div><h2>{item.label}</h2><p>{ui.mission}</p></div></div>
    </Stage>
  );
}

// ---------- "I don't want to" -> Nova offers the parent's Plan B (no penalty) ----------
export function PlanB({ item }) {
  const c = useChild();
  const ui = t(c.lang);
  const phrase = useSay('plan_b_offer');
  const base = item || c.today?.now;
  const planB = base?.plan_b;
  async function pick(w, method) {
    c.log(w.action === 'custom' ? 'okay' : w.action, w, method);
    if (w.action === 'yes') {
      const step = planB ? { id: planB.id || 'plan-b', label: planB.label, symbol: planB.symbol } : { id: 'plan-b', label: base?.label || '', symbol: base?.symbol };
      c.go('routine', { routine: { steps: [step] }, run: null, index: 0 });
    } else if (w.action === 'break') c.doBreak();
    else c.go('myday');
  }
  return (
    <Stage mood="kind" phrase={phrase} onPick={pick}>
      {planB && <div className="stepcard planb"><Icon name={planB.symbol || 'star'} size={96} /><div><h2>{planB.label}</h2><p>{ui.planB}</p></div></div>}
    </Stage>
  );
}

// ---------- Help: Nova offers help, answers are saved for the parent ----------
export function Help({ back }) {
  const c = useChild();
  const phrase = useSay('need_help');
  async function pick(w, method) { c.log(w.action === 'yes' ? 'yes' : 'okay', w, method); c.go(back?.name || 'myday', back?.props); }
  return <Stage mood="kind" phrase={phrase} onPick={pick} />;
}

// ---------- 7. Calm space ----------
export function Calm({ back }) {
  const c = useChild();
  const [phase, setPhase] = useState('break');
  const phrase = useSay('break');
  const [phraseNow, setPhraseNow] = useState(null);
  const [ack, setAck] = useState('');
  const shown = phraseNow || phrase;
  async function pick(w, method) {
    if (w.action === 'done' || (phase === 'back' && w.action === 'yes')) {
      c.log('done', w, method);
      if (phase === 'break') { const p = pickPhrase(c.pack, 'resume_after_break'); setPhase('back'); if (p) { setPhraseNow(p); c.speakPhrase(p); } }
      else c.go(back?.name || 'myday', back?.props);
    } else if (w.picture === 'person') { c.log('help', w, method); setAck(t(c.lang).sent); }
    else c.log(w.action === 'not_yet' ? 'not_yet' : 'okay', w, method); // "not yet": stay as long as needed
  }
  return <Stage mood="calm" calm phrase={shown} onPick={pick} ack={ack} bare />;
}

// ---------- Stop ----------
export function StopScreen() {
  const c = useChild();
  const phrase = useSay('mission_stopped');
  return (
    <Stage mood="calm" calm bare phrase={phrase} words={[]}>
      <button className="big" onClick={() => c.go('myday')}><Icon name="back" />{t(c.lang).back}</button>
    </Stage>
  );
}

// ---------- 8. Change preview ----------
export function Change() {
  const c = useChild();
  const phrase = useSay('plan_changed');
  async function pick(w, method) {
    c.log(w.action === 'custom' ? 'help' : w.action === 'yes' ? 'okay' : w.action, w, method);
    if (w.action === 'break') c.doBreak(); else if (w.action === 'yes') c.go('myday');
  }
  return <Stage mood="curious" phrase={phrase} onPick={pick} />;
}

// ---------- 6. Feelings (optional) ----------
const FEELS = [['good', 'good'], ['tired', 'tired'], ['too_loud', 'loud'], ['need_space', 'space']];
export function Feelings() {
  const c = useChild();
  const ui = t(c.lang);
  const words = FEELS.map(([type, picture]) => ({ word: ui.feel[type], picture, action: 'custom', type }));
  async function pick(w, method) { c.log(w.type, w, method); c.go('myday'); }
  // No approved Nova line exists for this yet, so the screen asks with a title instead of putting words in Nova's mouth.
  return (
    <Stage mood="curious" words={words} onPick={pick} phrase={null}>
      <h1 className="title">{ui.feelings}</h1>
    </Stage>
  );
}

// ---------- 9. Garden (no scores, no streaks) ----------
export function Garden() {
  const c = useChild();
  const ui = t(c.lang);
  const [items, setItems] = useState(null);
  useEffect(() => { getAchievements().then((r) => setItems(r.data)); }, []);
  return (
    <Stage mood="excited" words={[]} phrase={null}>
      <h1 className="title">{ui.garden}</h1>
      {items && !items.length && <p className="empty">{ui.gardenEmpty}</p>}
      <ul className="garden">{(items || []).map((a) => <li key={a.id}><Icon name="flower" size={64} /><span>{a.label}</span></li>)}</ul>
      <button className="big" onClick={() => c.go('myday')}><Icon name="back" />{ui.back}</button>
    </Stage>
  );
}

// ---------- 10. Settings (opened only through the grown-up PIN) ----------
export function Settings() {
  const c = useChild();
  const ui = t(c.lang);
  const a = c.avatar;
  const set = async (changes) => c.setAvatar(await saveAvatar(changes));
  const Toggle = ({ k, label }) => (
    <label className="row"><span>{label}</span><input type="checkbox" checked={a[k] !== false} onChange={(e) => set({ [k]: e.target.checked })} /></label>
  );
  const Seg = ({ k, opts }) => (
    <div className="seg">{opts.map(([v, l]) => <button key={v} className={a[k] === v ? 'sel' : ''} aria-pressed={a[k] === v} onClick={() => set({ [k]: v })}>{l}</button>)}</div>
  );
  return (
    <Stage mood="curious" words={[]} phrase={null} bare>
      <h1 className="title">{ui.settings}</h1>
      <div className="panel">
        <Toggle k="enabled" label={ui.novaOn} />
        <Toggle k="show_text" label={ui.showText} />
        <Toggle k="speak_phrases" label={ui.speak} />
        <Toggle k="voice_input_enabled" label={ui.mic} />
        <div className="row"><span>{ui.slowTalk}</span><Seg k="talk_speed" opts={[['normal', ui.normal], ['slow', ui.low]]} /></div>
        <div className="row"><span>{ui.motion}</span><Seg k="animation_level" opts={[['off', ui.off], ['low', ui.low], ['normal', ui.normal]]} /></div>
        <div className="row"><span>{ui.language}</span>
          <div className="seg">{[['en', 'English'], ['he', 'עברית'], ['ar', 'العربية']].map(([v, l]) => <button key={v} className={c.lang === v ? 'sel' : ''} onClick={() => c.setLanguage(v)}>{l}</button>)}</div></div>
      </div>
      <button className="big" onClick={() => c.go('myday')}><Icon name="back" />{ui.back}</button>
    </Stage>
  );
}
