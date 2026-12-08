// The only file the screens use to reach the backend.
//  - Reads: try the API; if the endpoint isn't built yet (404) or the server is off, use the last cached answer, then the mock.
//  - Writes: go through the offline queue (client_id on every action, retried until the server has it).
import { CHILD_ID, rawCall } from './http.js';
import { send } from './queue.js';
import { DEMO_PIN, MOCK_ACHIEVEMENTS, MOCK_AVATAR, MOCK_PACK, MOCK_ROUTINE, MOCK_TODAY } from './mock.js';

const cacheKey = (k) => `gnova.child.cache.${k}`;
const cacheGet = (k) => { try { return JSON.parse(localStorage.getItem(cacheKey(k))); } catch { return null; } };
const cacheSet = (k, v) => { try { localStorage.setItem(cacheKey(k), JSON.stringify(v)); } catch { /* ignore */ } };

async function read(path, key, mock) {
  try {
    const { status, data } = await rawCall('GET', path);
    if (status === 200 && data) { cacheSet(key, data); return { data, source: 'api' }; }
    if (![404, 501].includes(status)) console.warn('[child] GET', path, status);
  } catch { /* offline */ }
  const cached = cacheGet(key);
  return cached ? { data: cached, source: 'cache' } : { data: mock, source: 'mock' };
}

const base = `/children/${CHILD_ID}`;
const now = () => new Date().toISOString();

export const getPhrasePack = (language) => read(`${base}/avatar/phrase-pack${language ? `?language=${language}` : ''}`, `pack.${language || 'default'}`, MOCK_PACK);
export const getAvatar = () => read(`${base}/avatar`, 'avatar', MOCK_AVATAR);
export const getToday = () => read(`${base}/today`, 'today', MOCK_TODAY);
export const getAchievements = () => read(`${base}/achievements`, 'achievements', MOCK_ACHIEVEMENTS);
// The routine My Day points to (today.routine_id); without one, the weekday morning routine.
export async function getRoutine(routineId) {
  const { data } = await read(`${base}/routines`, 'routines', [MOCK_ROUTINE]);
  return (routineId && data.find((r) => r.id === routineId))
    || data.find((r) => r.type === 'morning' && r.day_type === 'weekday') || data[0] || MOCK_ROUTINE;
}

// Where to continue today's routine, from My Day: the routine, the step Maya is on, and today's run.
// Steps already done or skipped today are not repeated; a run in progress is continued instead of starting a new one.
export async function continueRoutine() {
  const { data: today } = await getToday();
  const routine = await getRoutine(today?.routine_id);
  const sameRoutine = !today?.routine_id || today.routine_id === routine.id;
  const nowId = sameRoutine && today?.now?.kind === 'routine_step' ? today.now.id : null;
  const at = nowId ? routine.steps.findIndex((s) => s.id === nowId) : 0;
  const run = sameRoutine && today?.run_id
    ? { id: today.run_id, routine_id: routine.id, status: 'in_progress' }
    : await startRun(routine.id);
  return { routine, run, index: Math.max(0, at), today };
}

export async function saveAvatar(changes) {
  try {
    const { status, data } = await rawCall('PUT', `${base}/avatar`, changes);
    if (status === 200) { cacheSet('avatar', data); return data; }
  } catch { /* offline: keep the change locally */ }
  const merged = { ...(cacheGet('avatar') || MOCK_AVATAR), ...changes };
  cacheSet('avatar', merged);
  return merged;
}

// Start a routine run. Needs the new run's id, so it is not queued: if the endpoint isn't there we use a local id.
export async function startRun(routineId, mode = 'child_autonomy') {
  try {
    const { status, data } = await rawCall('POST', `/routines/${routineId}/runs`, { mode });
    if (status === 201 && data?.id) return data;
  } catch { /* offline */ }
  return { id: `local-${crypto.randomUUID()}`, routine_id: routineId, mode, status: 'in_progress', local: true };
}

// Step action: done / need_help / skip (never recorded as failure).
export const stepEvent = (runId, stepId, action) =>
  send('POST', `/routine-runs/${runId}/steps/${stepId}/events`, { action, occurred_at: now() });

// Child answer or action: help, break, stop, done, yes, not_yet, dont_want, liked_it, okay, not_for_me, good, tired, too_loud, need_space.
// Only the matched word is sent, never audio.
export const childEvent = (type, { word, method = 'tap', stepId } = {}) =>
  send('POST', `${base}/child-events`, { type, input_method: method, said_word: word || undefined, routine_step_id: stepId || undefined, occurred_at: now() });

// Checks the grown-up PIN on the server. Only the server decides: a wrong PIN, no connection or an error never
// opens the gate. Returns { verified, gateToken?, lockedUntil?, reason? }
//   reason: 'pin_not_set' (no PIN yet: ask the parent to choose one) · 'offline' · 'unavailable'
// The demo PIN works only on a developer machine (npm run dev) when the server has no gate endpoint at all (404).
export async function verifyPin(pin) {
  let res;
  try {
    res = await rawCall('POST', '/me/parent-gate/verify', { pin });
  } catch {
    return { verified: false, reason: 'offline' };
  }
  const { status, data } = res;
  if (status === 200) return { verified: data?.verified === true, gateToken: data?.gate_token, lockedUntil: data?.locked_until };
  if (status === 409 && data?.code === 'pin_not_set') return { verified: false, reason: 'pin_not_set' };
  if (status === 404 && import.meta.env.DEV) return { verified: pin === DEMO_PIN, demo: true };
  return { verified: false, reason: 'unavailable' };
}

// Sets the grown-up PIN (first time, when the server says no PIN is set yet). Returns { ok, reason? }
//   reason: 'too_easy' (the server refuses PINs like 1234 or 1111) · 'offline' · 'unavailable'
export async function savePin(pin) {
  let res;
  try {
    res = await rawCall('PUT', '/me/parent-gate/pin', { pin });
  } catch {
    return { ok: false, reason: 'offline' };
  }
  if (res.status === 204) return { ok: true };
  if (res.status === 422) return { ok: false, reason: 'too_easy' };
  return { ok: false, reason: 'unavailable' };
}
