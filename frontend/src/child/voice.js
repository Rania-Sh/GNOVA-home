// Voice, all on the device (spec: only the matched word goes to the API, never audio).
// Nova talking = speechSynthesis. Maya talking = SpeechRecognition, matched against the phrase's expected_words.
// Privacy note: in some browsers (Chrome) SpeechRecognition sends audio to the browser vendor's speech service.
// Our API never receives it, but turn the microphone off in Settings for families who don't want that.
const LANG = { en: 'en-US', he: 'he-IL', ar: 'ar-SA' };

export function speak(text, { lang = 'en', slow = false } = {}) {
  if (!('speechSynthesis' in window) || !text) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = LANG[lang] || 'en-US';
  u.rate = slow ? 0.75 : 0.95;
  speechSynthesis.speak(u);
}
export const stopSpeaking = () => { if ('speechSynthesis' in window) speechSynthesis.cancel(); };

const SR = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
export const canListen = () => Boolean(SR);

const norm = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim();
export function matchWord(heard, expected) {
  const h = norm(heard);
  return expected.find((e) => { const w = norm(e.word); return w && (h === w || h.includes(w)); }) || null;
}

// Listens once. Calls onMatch(expectedWord) or onNoMatch(). The transcript itself is never kept or sent.
export function listen({ lang, expected, onMatch, onNoMatch, onEnd }) {
  if (!SR) { onEnd?.(); return () => {}; }
  const r = new SR();
  r.lang = LANG[lang] || 'en-US';
  r.interimResults = false;
  r.maxAlternatives = 3;
  let handled = false;
  r.onresult = (ev) => {
    handled = true;
    const hit = [...ev.results[0]].map((a) => matchWord(a.transcript, expected)).find(Boolean);
    hit ? onMatch(hit) : onNoMatch();
  };
  r.onerror = () => { onEnd?.(); };
  r.onend = () => { if (!handled) onNoMatch?.(); onEnd?.(); };
  try { r.start(); } catch { onEnd?.(); }
  return () => { try { r.abort(); } catch { /* already stopped */ } };
}
