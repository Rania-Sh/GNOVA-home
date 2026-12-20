// Offline writes: every action gets a client_id and is kept in localStorage until the server accepts it.
// The server treats the same client_id as the same action (409 = already saved), so retries never duplicate.
import { newId } from './uuid.js';


import { rawCall } from './http.js';

const KEY = 'gnova.child.queue.v1';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const write = (q) => { try { localStorage.setItem(KEY, JSON.stringify(q)); } catch { /* storage full or blocked */ } };

// 'done' = stop retrying (saved, duplicate, endpoint not built yet, or a bug we can't fix by retrying).
// 'retry' = keep it for later (offline or server error).
async function attempt(job) {
  try {
    const { status } = await rawCall(job.method, job.path, job.body);
    if (status >= 500) return 'retry';
    if (status >= 400 && ![404, 409].includes(status)) console.warn('[child] write rejected', status, job.path);
    return 'done'; // 404: the planned endpoint isn't built yet, so the demo carries on without it
  } catch {
    return 'retry';
  }
}

export async function send(method, path, body = {}) {
  const job = { method, path, body: { ...body, client_id: body.client_id ?? newId() } };
  if ((await attempt(job)) === 'retry') { write([...read(), job]); return { queued: true }; }
  return { queued: false };
}

let flushing = false;
export async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    const sent = new Set();
    for (const job of read()) if ((await attempt(job)) === 'done') sent.add(job.body.client_id);
    write(read().filter((j) => !sent.has(j.body.client_id))); // anything added meanwhile stays
  } finally { flushing = false; }
}
export const pending = () => read().length;

window.addEventListener('online', flush);
setInterval(flush, 15000);
