import { useEffect, useRef, useState } from 'react';
import { TALK_FRAMES, renderNova } from './NovaFaces.jsx';
import Icon from './icons.jsx';
import { useChild } from './ctx.js';
import { savePin, verifyPin } from './api.js';
import { canListen, listen } from './voice.js';
import { wordsOf } from './phrases.js';
import { t } from './ui.js';

// Nova the bunny, one of her 5 moods: happy, excited (proud), kind (listening), curious, calm.
// While she speaks, her mouth moves (closed / half open / open), unless movement is off, the calm view is on,
// or the device asks for less motion.
export function Nova({ mood = 'happy', size = 300 }) {
  const { avatar, speaking, lowStim } = useChild();
  const [frame, setFrame] = useState(0);
  const motion = lowStim ? 'off' : avatar.animation_level || 'normal';
  const talking = Boolean(speaking) && motion !== 'off';
  useEffect(() => {
    setFrame(0);
    const lessMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!talking || lessMotion) return undefined;
    const id = setInterval(() => setFrame((f) => (f + 1) % TALK_FRAMES.length), 140);
    return () => clearInterval(id);
  }, [talking]);
  if (avatar.enabled === false) return null;
  return (
    <div className={`nova anim-${motion}`}>
      <svg viewBox="0 0 220 230" width={size} height={size * 1.045} role="img" aria-label={`${avatar.name || 'Nova'}`}>
        {renderNova(mood, talking ? TALK_FRAMES[frame] : undefined)}
      </svg>
      <span className="nm">{avatar.name || 'Nova'}</span>
    </div>
  );
}

// Speech bubble with a replay button. If the family turned text off, only the replay button shows.
export function Bubble({ phrase, dim = false }) {
  const { avatar, replay, lang } = useChild();
  if (!phrase) return null;
  const showText = avatar.show_text !== false;
  return (
    <div className={'say' + (dim ? ' old' : '')}>
      {showText ? <p>{phrase.text}</p> : <p className="sr">{phrase.text}</p>}
      {!dim && <button className="rp" aria-label="Hear Nova again" onClick={() => replay(phrase)}><Icon name="speaker" /></button>}
    </div>
  );
}

const TONE = { yes: 'tone-go', done: 'tone-go', not_yet: 'tone-wait', dont_want: 'tone-no', help: 'tone-help', break: 'tone-wait', stop: 'tone-wait', custom: 'tone-go' };

// 2-3 big picture buttons. Maya taps one, or says its word: the mic matches speech against expected_words on this device.
export function AnswerBar({ words, onPick, ack }) {
  const { avatar, lang, noMatch, speaking } = useChild();
  const ui = t(lang);
  const [on, setOn] = useState(false);
  const stop = useRef(null);
  const micAllowed = avatar.voice_input_enabled !== false && canListen();

  function startListening() {
    if (!micAllowed || on) return;
    setOn(true);
    stop.current = listen({
      lang, expected: words,
      onMatch: (w) => { try { localStorage.setItem('gnova.mic', '1'); } catch { /* ignore */ } onPick(w, 'voice'); },
      onNoMatch: noMatch,
      onEnd: () => setOn(false),
    });
  }
  useEffect(() => () => stop.current?.(), []);
  // Once the family has used the mic, listen again after Nova finishes talking. Tapping always works.
  useEffect(() => {
    let allowed = false;
    try { allowed = localStorage.getItem('gnova.mic') === '1'; } catch { /* ignore */ }
    if (!allowed || !micAllowed || speaking) return undefined;
    const id = setTimeout(startListening, 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [words, speaking]);

  return (
    <div className="answers" role="group" aria-label={ui.sayOrTap}>
      <button className={'mic' + (on ? ' on' : '')} onClick={startListening} disabled={!micAllowed} aria-label={ui.listening}>
        <span className="micdot"><Icon name="mic" size={30} /></span>
        <span><b>{micAllowed ? ui.listening : ui.tapOnly}</b><small>{micAllowed ? ui.sayOrTap : ''}</small></span>
      </button>
      <div className="abtns" style={{ gridTemplateColumns: `repeat(${Math.min(words.length, 3)}, minmax(0,1fr))` }}>
        {words.map((w) => (
          <button key={w.word} className={'abtn ' + (TONE[w.action] || 'tone-go')} onClick={() => onPick(w, 'tap')}>
            <Icon name={w.picture} size={38} />“{w.word}”
          </button>
        ))}
      </div>
      {ack && <span className="ack" role="status">{ack}</span>}
    </div>
  );
}

// Always visible, on every screen: Help, Break, Stop. Never recorded as failure.
export function AlwaysBar() {
  const { doHelp, doBreak, doStop, lang } = useChild();
  const ui = t(lang);
  return (
    <div className="always">
      <button className="al a-help" onClick={doHelp}><Icon name="help" />{ui.help}</button>
      <button className="al a-break" onClick={doBreak}><Icon name="pause" />{ui.break}</button>
      <button className="al a-ghost" onClick={doStop}><Icon name="stop" />{ui.stop}</button>
      <div style={{ flex: 1 }} />
      <p className="madeby">{ui.plan}</p>
    </div>
  );
}

// The G-NOVA logo (public/logo.png). It is on every screen: in the top bar, on the calm screens and in the PIN box.
export function Logo({ className = 'logo' }) {
  return <img src="/logo.png" alt="G-NOVA" className={className} />;
}

// "Back to my day" at the top, next to the logo (screens that are not part of a routine, like Settings).
function BackButton({ onBack }) {
  const { lang } = useChild();
  return <button className="ib back" onClick={onBack}><Icon name="back" size={20} />{t(lang).back}</button>;
}

export function TopBar({ onBack }) {
  const { today, go, askGate, lang, screen, lowStim } = useChild();
  const ui = t(lang);
  // calm view: only "Now" (fewer things on screen)
  const chips = (lowStim ? [today?.now] : [today?.now, today?.next, today?.later]).filter(Boolean);
  return (
    <header className="top">
      <Logo />
      {onBack && <BackButton onBack={onBack} />}
      {chips.length > 0 && <nav className="day" aria-label="Today">
        {chips.map((c, i) => (
          <span key={c.id + i} className={'dc' + (i === 0 ? ' now' : '')} aria-current={i === 0 ? 'step' : undefined}>
            <span className="di"><Icon name={c.symbol || 'star'} size={20} /></span>{c.label}
          </span>
        ))}
      </nav>}
      <div style={{ flex: 1 }} />
      <button className="ib" onClick={() => go('missions')}><Icon name="star" size={20} />{ui.missions}</button>
      {today?.plan_changed_today && <button className="ib warn" onClick={() => go('change')}><Icon name="change" size={20} />{ui.changed}</button>}
      <button className="ib sq" aria-label={ui.settings} onClick={() => askGate(() => go('settings'))}><Icon name="settings" size={24} /></button>
      <button className="ib sq" aria-label={ui.exit} onClick={() => askGate(() => { window.location.hash = '#/parent-log'; })}><Icon name="lock" size={24} /></button>
    </header>
  );
}

// The common layout: top bar, Nova + her bubble, answer bar, Help/Break/Stop.
export function Stage({ mood = 'happy', phrase, oldPhrase, words, onPick, ack, children, calm = false, bare = false, onBack }) {
  const { nudge, lowStim } = useChild();
  const list = words ?? wordsOf(phrase);
  return (
    <div className={'app' + (calm ? ' calm' : '') + (lowStim ? ' lowstim' : '')}>
      {/* bare screens (Calm, Stop, Settings) have fewer things on screen: only the logo, no buttons */}
      {bare ? <header className="top"><Logo />{onBack && <BackButton onBack={onBack} />}</header> : <TopBar onBack={onBack} />}
      <section className="stage">
        <Nova mood={mood} />
        <div className="talk" aria-live="polite">
          {oldPhrase && <Bubble phrase={oldPhrase} dim />}
          <Bubble phrase={phrase} />
          {nudge && <Bubble phrase={nudge} dim />}
          {children}
        </div>
      </section>
      {list.length > 0 && <AnswerBar words={list} onPick={onPick} ack={ack} />}
      <AlwaysBar />
    </div>
  );
}

// Keypad to leave Child Mode or open Settings. Only the server can open it (the PIN is stored hashed there).
// Steps: 'enter' the PIN. If the server says no PIN exists yet, the parent first chooses one: 'create', then 'confirm'.
export function PinGate({ onSuccess, onCancel }) {
  const { lang } = useChild();
  const ui = t(lang);
  const [pin, setPin] = useState('');
  const [step, setStep] = useState('enter');
  const [first, setFirst] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [lockedUntil, setLockedUntil] = useState(null); // after 5 wrong PINs the server locks the gate for a few minutes
  const add = (d) => { setMsg(''); setPin((p) => (p.length < 8 ? p + d : p)); };
  const title = { enter: ui.enterCode, create: ui.gate.choose, confirm: ui.gate.repeat }[step];

  // Unlock the keypad by itself when the lock ends.
  useEffect(() => {
    if (!lockedUntil) return undefined;
    const id = setTimeout(() => setLockedUntil(null), Math.max(0, lockedUntil - Date.now()) + 500);
    return () => clearTimeout(id);
  }, [lockedUntil]);
  const lockText = lockedUntil
    && ui.gate.locked(new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' }).format(lockedUntil));

  async function submit() {
    if (pin.length < 4 || busy || lockedUntil) return;
    const typed = pin;
    setPin('');
    setBusy(true);
    try {
      if (step === 'enter') {
        const r = await verifyPin(typed);
        if (r.verified) return onSuccess();
        if (r.lockedUntil) { setLockedUntil(new Date(r.lockedUntil)); setMsg(''); return undefined; }
        if (r.reason === 'pin_not_set') { setStep('create'); return undefined; }
        setMsg(r.reason ? ui.gate[r.reason] : ui.wrong);
      } else if (step === 'create') {
        setFirst(typed);
        setStep('confirm');
      } else {
        if (typed !== first) { setStep('create'); setMsg(ui.gate.differ); return undefined; }
        const s = await savePin(typed);
        if (s.ok) return onSuccess(); // the parent just chose the code, so the gate opens
        setStep('create');
        setMsg(ui.gate[s.reason === 'too_easy' ? 'tooEasy' : s.reason]);
      }
    } finally {
      setBusy(false);
    }
    return undefined;
  }
  return (
    <div className="gate" role="dialog" aria-modal="true" aria-label={ui.grownup}>
      <div className="gatebox">
        <Logo className="logo gate-logo" />
        <Icon name="lock" size={36} />
        <h2>{title}</h2>
        <div className="dots" aria-live="polite">{pin.split('').map((_, i) => <i key={i} />)}</div>
        {(lockText || msg) && <p className="bad" role="alert">{lockText || msg}</p>}
        <div className="pad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} onClick={() => add(d)} disabled={!!lockedUntil}>{d}</button>)}
          <button className="alt" onClick={onCancel}>{ui.cancel}</button>
          <button onClick={() => add('0')} disabled={!!lockedUntil}>0</button>
          <button className="alt go" onClick={submit} disabled={pin.length < 4 || busy || !!lockedUntil}>{ui.ok}</button>
        </div>
      </div>
    </div>
  );
}
