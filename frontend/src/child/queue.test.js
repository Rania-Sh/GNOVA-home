import { beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'gnova.child.queue.v1';
let send, flush, pending, rawCall;

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  vi.doMock('./http.js', () => ({ rawCall: vi.fn() }));
  ({ rawCall } = await import('./http.js'));
  ({ send, flush, pending } = await import('./queue.js'));
});

const stored = () => JSON.parse(localStorage.getItem(KEY) || '[]');

describe('send', () => {
  it('sends immediately and reports it was not queued when it goes through', async () => {
    rawCall.mockResolvedValue({ status: 201, data: { id: 'x' } });
    const r = await send('POST', '/p', { a: 1 });
    expect(r).toEqual({ queued: false });
    expect(pending()).toBe(0);
  });
  it('adds a client_id to every action', async () => {
    rawCall.mockResolvedValue({ status: 201, data: {} });
    await send('POST', '/p', { a: 1 });
    const body = rawCall.mock.calls[0][2];
    expect(body.a).toBe(1);
    expect(body.client_id).toEqual(expect.any(String));
  });
  it('keeps a client_id the caller already gave', async () => {
    rawCall.mockResolvedValue({ status: 201, data: {} });
    await send('POST', '/p', { client_id: 'mine' });
    expect(rawCall.mock.calls[0][2].client_id).toBe('mine');
  });
  it('queues the write when the network is down', async () => {
    rawCall.mockRejectedValue(new TypeError('offline'));
    const r = await send('POST', '/p', { a: 1 });
    expect(r).toEqual({ queued: true });
    expect(pending()).toBe(1);
    expect(stored()[0]).toMatchObject({ method: 'POST', path: '/p' });
  });
  it('queues the write on a server error (5xx)', async () => {
    rawCall.mockResolvedValue({ status: 503, data: null });
    expect((await send('POST', '/p')).queued).toBe(true);
    expect(pending()).toBe(1);
  });
  it.each([404, 409])('does not queue on %i (endpoint not built yet / already saved)', async (status) => {
    rawCall.mockResolvedValue({ status, data: null });
    const r = await send('POST', '/p');
    expect(r.queued).toBe(false);
    expect(pending()).toBe(0);
  });
  it('does not retry a rejected request (422) and warns instead', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    rawCall.mockResolvedValue({ status: 422, data: { code: 'invalid' } });
    const r = await send('POST', '/p');
    expect(r).toEqual({ queued: false });
    expect(pending()).toBe(0);
    expect(warn).toHaveBeenCalled();
  });
  it('keeps earlier queued jobs when another one is queued', async () => {
    rawCall.mockRejectedValue(new Error('offline'));
    await send('POST', '/1');
    await send('POST', '/2');
    expect(stored().map((j) => j.path)).toEqual(['/1', '/2']);
  });
});

describe('flush', () => {
  it('sends queued jobs once the server is back, with the SAME client_id, and empties the queue', async () => {
    rawCall.mockRejectedValue(new Error('offline'));
    await send('POST', '/p', { a: 1 });
    const id = stored()[0].body.client_id;

    rawCall.mockReset();
    rawCall.mockResolvedValue({ status: 201, data: {} });
    await flush();
    expect(rawCall).toHaveBeenCalledTimes(1);
    expect(rawCall.mock.calls[0][2].client_id).toBe(id);
    expect(pending()).toBe(0);
  });
  it('keeps only the jobs that still fail', async () => {
    rawCall.mockRejectedValue(new Error('offline'));
    await send('POST', '/ok');
    await send('POST', '/bad');
    rawCall.mockReset();
    rawCall.mockImplementation(async (m, path) => (path === '/ok' ? { status: 201, data: {} } : { status: 500, data: null }));
    await flush();
    expect(stored().map((j) => j.path)).toEqual(['/bad']);
  });
  it('treats 409 (already saved) as done so retries never duplicate', async () => {
    rawCall.mockRejectedValue(new Error('offline'));
    await send('POST', '/p');
    rawCall.mockReset();
    rawCall.mockResolvedValue({ status: 409, data: null });
    await flush();
    expect(pending()).toBe(0);
  });
  it('does nothing when the queue is empty', async () => {
    await flush();
    expect(rawCall).not.toHaveBeenCalled();
  });
  it('ignores a second flush while one is running', async () => {
    rawCall.mockRejectedValue(new Error('offline'));
    await send('POST', '/p');
    rawCall.mockReset();
    let release;
    rawCall.mockImplementation(() => new Promise((res) => { release = () => res({ status: 201, data: {} }); }));
    const first = flush();
    await flush(); // returns straight away
    release();
    await first;
    expect(rawCall).toHaveBeenCalledTimes(1);
  });
  it('is triggered by the browser "online" event', async () => {
    rawCall.mockRejectedValue(new Error('offline'));
    await send('POST', '/p');
    rawCall.mockReset();
    rawCall.mockResolvedValue({ status: 201, data: {} });
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(pending()).toBe(0));
  });
});

describe('pending / corrupted storage', () => {
  it('treats corrupted queue data as an empty queue instead of crashing', () => {
    localStorage.setItem(KEY, '{not json');
    expect(pending()).toBe(0);
  });
});
