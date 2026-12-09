// One place that talks to the backend. Child Mode runs inside the parent's session on the family tablet,
// so every call uses the parent token (spec 1.2). Demo token for now: the real login comes later.
export const CHILD_ID = '11111111-1111-4111-8111-111111111111'; // Maya (synthetic)
let token = 'demo-parent-token';
export const setToken = (t) => { token = t; };

// Returns { status, data }. Throws only when the network is down (so callers can queue the write).
export async function rawCall(method, path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/v1${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { status: res.status, data };
}
