// Offline writes: every action gets a client_id and is kept in localStorage until the server accepts it.
// The server treats the same client_id as the same action (409 = already saved), so retries never duplicate.
import { rawCall } from './http.js';

const KEY = 'gnova.child.queue.v1';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const write = (q) => { try { localStorage.setItem(KEY, JSON.stringify(q)); } catch { /* storage full or blocked */ } };

// outcome 'done' = stop retrying (saved, duplicate, endpoint not built yet, or a bug we can't fix by retrying).
// outcome 'retry' = keep it for later (offline or server error).
// The server's answer (status, data) comes back too, so a screen can use it (e.g. the new garden flower).
async function attempt(job) {
  try {
    const { status, data } = await rawCall(job.method, job.path, job.body);
    if (status >= 500) return { outcome: 'retry' };
    if (status >= 400 && ![404, 409].includes(status)) console.warn('[child] write rejected', status, job.path);
    return { outcome: 'done', status, data }; // 404: the planned endpoint isn't built yet, so the demo carries on without it
  } catch {
    return { outcome: 'retry' };
  }
}

// Sends now; if that fails it is queued. Returns { queued } and, when it went through now, { status, data }.
export async function send(method, path, body = {}) {
  const job = { method, path, body: { ...body, client_id: body.client_id ?? crypto.randomUUID() } };
  const r = await attempt(job);
  if (r.outcome === 'retry') { write([...read(), job]); return { queued: true }; }
  return { queued: false, status: r.status, data: r.data };
}

let flushing = false;
export async function flush() {
  if (flushing) return;
  flushing = true;
  const keep = [];
  for (const job of read()) if ((await attempt(job)).outcome === 'retry') keep.push(job);
  write(keep);
  flushing = false;
}
export const pending = () => read().length;

window.addEventListener('online', flush);
setInterval(flush, 15000);
