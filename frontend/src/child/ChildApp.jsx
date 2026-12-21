import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './child.css';
import { ChildCtx } from './ctx.js';
import { PinGate, Logo } from './components.jsx';
import Icon from './icons.jsx';
import { Calm, Change, Feelings, Finish, Garden, Help, Missions, MyDay, PlanB, Routine, Settings, StopScreen } from './screens.jsx';
import { childEvent, getAvatar, getPhrasePack, getToday } from './api.js';
import { flush } from './queue.js';
import { speak, stopSpeaking } from './voice.js';
import { pickPhrase } from './phrases.js';
import { isRtl, t } from './ui.js';

const SCREENS = { myday: MyDay, routine: Routine, finish: Finish, missions: Missions, planb: PlanB, help: Help, calm: Calm, stop: StopScreen,
  change: Change, feelings: Feelings, garden: Garden, settings: Settings };

export default function ChildApp() {
  const [pack, setPack] = useState(null);
  const [avatar, setAvatar] = useState(null);
  const [today, setToday] = useState(null);
  const [screen, setScreen] = useState({ name: 'myday', props: {} });
  const [gate, setGate] = useState(null);
  const [nudge, setNudge] = useState(null);
  const [speaking, setSpeaking] = useState(false);
  const [lang, setLang] = useState(() => localStorage.getItem('gnova.lang') || null);
  const [flower, setFlower] = useState(null); // a garden flower that just grew, shown for a few seconds
  const lastCue = useRef(0);
  const prev = useRef({ name: 'myday', props: {} });

  useEffect(() => {
    if (!flower) return undefined;
    const id = setTimeout(() => setFlower(null), 4000);
    return () => clearTimeout(id);
  }, [flower]);

  // Every child event goes through here, so a flower the server grows for it is shown (new_achievement).
  const sendEvent = useCallback((type, opts) => childEvent(type, opts)
    .then((r) => { if (r?.data?.new_achievement) setFlower(r.data.new_achievement); return r; })
    .catch(() => null), []);

  const loadPack = useCallback(async (language) => {
    const [p, a, td] = await Promise.all([getPhrasePack(language), getAvatar(), getToday()]);
    setPack(p.data); setAvatar(a.data); setToday(td.data); setLang(language || p.data.language || 'en');
  }, []);
  useEffect(() => { loadPack(lang || undefined); flush(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const language = lang || 'en';
  useEffect(() => { document.documentElement.dir = isRtl(language) ? 'rtl' : 'ltr'; document.documentElement.lang = language; }, [language]);

  const speakPhrase = useCallback((phrase) => {
    if (!phrase || !avatar) return;
    lastCue.current = Date.now();
    if (avatar.speak_phrases === false || avatar.enabled === false) return;
    setSpeaking(true);
    speak(phrase.text, { lang: language, slow: avatar.talk_speed === 'slow' });
    setTimeout(() => setSpeaking(false), Math.min(8000, 600 + phrase.text.length * 70));
  }, [avatar, language]);

  const go = useCallback((name, props = {}) => {
    stopSpeaking(); setNudge(null);
    setScreen((cur) => { if (!['help', 'calm', 'stop', 'settings'].includes(name)) prev.current = { name, props }; else prev.current = cur; return { name, props }; });
  }, []);

  const api = useMemo(() => ({
    pack, avatar, today, lang: language, screen, nudge, speaking, go, speakPhrase,
    lowStim: today?.low_stimulation === true, // calm view, set in the child's accessibility profile
    setAvatar, setLanguage: (l) => { localStorage.setItem('gnova.lang', l); loadPack(l); },
    setToday,
    refreshToday: async () => { const td = await getToday(); setToday(td.data); return td.data; },
    replay: speakPhrase,
    cueAllowed: () => Date.now() - lastCue.current >= (pack?.rules?.min_seconds_between_cues ?? 8) * 1000,
    noMatch: () => { const p = pickPhrase(pack, 'voice_no_match'); if (p) { setNudge(p); speakPhrase(p); } },
    log: (type, w, method = 'tap', stepId) => sendEvent(type, { word: w?.word, method, stepId }),
    askGate: (then) => setGate({ then }),
    doHelp: () => { sendEvent('help'); go('help', { back: prev.current }); },
    doBreak: () => { sendEvent('break'); go('calm', { back: prev.current }); },
    doStop: () => { sendEvent('stop'); go('stop'); },
  }), [pack, avatar, today, language, screen, nudge, speaking, go, speakPhrase, loadPack, sendEvent]);

  if (!pack || !avatar) return <div className="loading"><Logo /><span>{t(language).loading}</span></div>;
  const Screen = SCREENS[screen.name] || MyDay;
  return (
    <ChildCtx.Provider value={api}>
      <Screen key={screen.name + (screen.props.index ?? '')} {...screen.props} />
      {gate && <PinGate onCancel={() => setGate(null)} onSuccess={() => { const g = gate; setGate(null); g.then(); }} />}
      {flower && (
        <div className="flower-toast" role="status">
          <Icon name="flower" size={44} />
          <span><b>{t(language).newFlower}</b>{flower.label}</span>
        </div>
      )}
    </ChildCtx.Provider>
  );
}
