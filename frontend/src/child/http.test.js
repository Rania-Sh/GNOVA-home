import { beforeEach, describe, expect, it, vi } from 'vitest';

let rawCall, setToken, CHILD_ID;
beforeEach(async () => {
  vi.resetModules(); // the token is module state: start every test from the default
  ({ rawCall, setToken, CHILD_ID } = await import('./http.js'));
});

const fakeFetch = (status, json) =>
  vi.spyOn(globalThis, 'fetch').mockResolvedValue({ status, json: async () => { if (json === undefined) throw new Error('no body'); return json; } });

describe('rawCall', () => {
  it('calls /api/v1 + path with the method, JSON header and the demo token', async () => {
    const f = fakeFetch(200, { ok: 1 });
    await rawCall('GET', '/today');
    const [url, opts] = f.mock.calls[0];
    expect(url).toBe('/api/v1/today');
    expect(opts.method).toBe('GET');
    expect(opts.headers['Content-Type']).toBe('application/json');
    expect(opts.headers.Authorization).toBe('Bearer demo-parent-token');
    expect(opts.body).toBeUndefined();
  });
  it('sends the body as JSON', async () => {
    const f = fakeFetch(201, { id: 1 });
    await rawCall('POST', '/x', { a: 1 });
    expect(f.mock.calls[0][1].body).toBe('{"a":1}');
  });
  it('uses the token set by setToken, and sends no Authorization header without one', async () => {
    const f = fakeFetch(200, {});
    setToken('abc');
    await rawCall('GET', '/x');
    expect(f.mock.calls[0][1].headers.Authorization).toBe('Bearer abc');
    setToken('');
    await rawCall('GET', '/x');
    expect(f.mock.calls[1][1].headers.Authorization).toBeUndefined();
  });
  it('returns { status, data } and does not throw on HTTP errors', async () => {
    fakeFetch(422, { code: 'invalid' });
    await expect(rawCall('POST', '/x', {})).resolves.toEqual({ status: 422, data: { code: 'invalid' } });
  });
  it('returns data null for 204 without reading a body', async () => {
    fakeFetch(204);
    await expect(rawCall('DELETE', '/x')).resolves.toEqual({ status: 204, data: null });
  });
  it('returns data null when the body is not JSON', async () => {
    fakeFetch(502); // json() throws
    await expect(rawCall('GET', '/x')).resolves.toEqual({ status: 502, data: null });
  });
  it('throws when the network is down, so the caller can queue the write', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(rawCall('GET', '/x')).rejects.toThrow();
  });
  it('exports the demo child id', () => {
    expect(CHILD_ID).toMatch(/^[0-9a-f-]{36}$/);
  });
});

