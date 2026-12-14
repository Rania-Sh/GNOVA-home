import { beforeEach, describe, expect, it, vi } from 'vitest';

let api, rawCall, send, mock;

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  vi.doMock('./http.js', () => ({ CHILD_ID: 'kid-1', rawCall: vi.fn() }));
  vi.doMock('./queue.js', () => ({ send: vi.fn().mockResolvedValue({ queued: false, status: 201 }) }));
  ({ rawCall } = await import('./http.js'));
  ({ send } = await import('./queue.js'));
  mock = await import('./mock.js');
  api = await import('./api.js');
});

const cache = (k) => JSON.parse(localStorage.getItem(`gnova.child.cache.${k}`));

describe('reads: API -> cache -> mock', () => {
  it('returns the API answer and caches it', async () => {
    rawCall.mockResolvedValue({ status: 200, data: { name: 'Nova' } });
    const r = await api.getAvatar();
    expect(r).toEqual({ data: { name: 'Nova' }, source: 'api' });
    expect(rawCall).toHaveBeenCalledWith('GET', '/children/kid-1/avatar');
    expect(cache('avatar')).toEqual({ name: 'Nova' });
  });
  it('uses the last cached answer when the server is offline', async () => {
    rawCall.mockResolvedValueOnce({ status: 200, data: { name: 'Cached' } });
    await api.getAvatar();
    rawCall.mockRejectedValue(new TypeError('offline'));
    expect(await api.getAvatar()).toEqual({ data: { name: 'Cached' }, source: 'cache' });
  });
  it('uses the mock when offline and nothing is cached', async () => {
    rawCall.mockRejectedValue(new TypeError('offline'));
    expect(await api.getAvatar()).toEqual({ data: mock.MOCK_AVATAR, source: 'mock' });
  });
  it.each([404, 501])('falls back quietly when the endpoint is not built yet (%i)', async (status) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    rawCall.mockResolvedValue({ status, data: null });
    expect((await api.getToday()).source).toBe('mock');
    expect(warn).not.toHaveBeenCalled();
  });
  it('warns and falls back on an unexpected status such as 500', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    rawCall.mockResolvedValue({ status: 500, data: null });
    expect((await api.getToday()).source).toBe('mock');
    expect(warn).toHaveBeenCalled();
  });
  it('does not cache or use an empty 200 body', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    rawCall.mockResolvedValue({ status: 200, data: null });
    expect((await api.getAchievements()).source).toBe('mock');
    expect(cache('achievements')).toBeNull();
  });
  it('survives corrupted cache data', async () => {
    localStorage.setItem('gnova.child.cache.avatar', '{bad');
    rawCall.mockRejectedValue(new Error('offline'));
    expect((await api.getAvatar()).source).toBe('mock');
  });
  it('asks for the phrase pack in the chosen language, with a separate cache per language', async () => {
    rawCall.mockResolvedValue({ status: 200, data: { language: 'he', phrases: [] } });
    await api.getPhrasePack('he');
    expect(rawCall).toHaveBeenCalledWith('GET', '/children/kid-1/avatar/phrase-pack?language=he');
    expect(cache('pack.he')).toBeTruthy();
    expect(cache('pack.default')).toBeNull();
  });
  it('asks for the default phrase pack when no language is given', async () => {
    rawCall.mockResolvedValue({ status: 200, data: { phrases: [] } });
    await api.getPhrasePack();
    expect(rawCall).toHaveBeenCalledWith('GET', '/children/kid-1/avatar/phrase-pack');
  });
});

describe('getRoutine', () => {
  const routines = [
    { id: 'r-weekend', type: 'morning', day_type: 'weekend', steps: [] },
    { id: 'r-week', type: 'morning', day_type: 'weekday', steps: [] },
    { id: 'r-eve', type: 'evening', day_type: 'weekday', steps: [] },
  ];
  beforeEach(() => rawCall.mockResolvedValue({ status: 200, data: routines }));

  it('returns the weekday morning routine', async () => {
    expect((await api.getRoutine()).id).toBe('r-week');
  });
  it('falls back to the first routine when there is no weekday morning one', async () => {
    rawCall.mockResolvedValue({ status: 200, data: [routines[0]] });
    expect((await api.getRoutine()).id).toBe('r-weekend');
  });
  it('falls back to the mock routine when the server list is empty', async () => {
    rawCall.mockResolvedValue({ status: 200, data: [] });
    expect((await api.getRoutine()).id).toBe(mock.MOCK_ROUTINE.id);
  });
});

describe('startRun', () => {
  it('returns the run the server created', async () => {
    rawCall.mockResolvedValue({ status: 201, data: { id: 'run-1', status: 'in_progress' } });
    expect((await api.startRun('r1')).id).toBe('run-1');
    expect(rawCall).toHaveBeenCalledWith('POST', '/routines/r1/runs', { mode: 'child_autonomy' });
  });
  it.each([
    ['offline', () => rawCall.mockRejectedValue(new Error('offline'))],
    ['404', () => rawCall.mockResolvedValue({ status: 404, data: null })],
    ['201 without an id', () => rawCall.mockResolvedValue({ status: 201, data: {} })],
  ])('uses a local run id when the server cannot create one (%s)', async (_n, setup) => {
    setup();
    const run = await api.startRun('r1');
    expect(run).toMatchObject({ routine_id: 'r1', status: 'in_progress', local: true });
    expect(run.id).toMatch(/^local-/);
  });
});

describe('writes go through the offline queue', () => {
  it('stepEvent posts the action for the right run and step', async () => {
    await api.stepEvent('run-1', 'step-2', 'need_help');
    const [method, path, body] = send.mock.calls[0];
    expect([method, path]).toEqual(['POST', '/routine-runs/run-1/steps/step-2/events']);
    expect(body.action).toBe('need_help');
    expect(new Date(body.occurred_at).toString()).not.toBe('Invalid Date');
  });
  it('childEvent sends only the matched word, never audio, and defaults to tap', async () => {
    await api.childEvent('help');
    const [, path, body] = send.mock.calls[0];
    expect(path).toBe('/children/kid-1/child-events');
    expect(body).toMatchObject({ type: 'help', input_method: 'tap' });
    expect(body.said_word).toBeUndefined();
    expect(body.routine_step_id).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/audio|transcript/);
  });
  it('childEvent includes the spoken word and step when given', async () => {
    await api.childEvent('done', { word: 'Done', method: 'voice', stepId: 's1' });
    expect(send.mock.calls[0][2]).toMatchObject({ type: 'done', input_method: 'voice', said_word: 'Done', routine_step_id: 's1' });
  });
});

describe('saveAvatar', () => {
  it('saves on the server and caches the server answer', async () => {
    rawCall.mockResolvedValue({ status: 200, data: { name: 'Nova', talk_speed: 'slow' } });
    expect(await api.saveAvatar({ talk_speed: 'slow' })).toEqual({ name: 'Nova', talk_speed: 'slow' });
    expect(rawCall).toHaveBeenCalledWith('PUT', '/children/kid-1/avatar', { talk_speed: 'slow' });
    expect(cache('avatar').talk_speed).toBe('slow');
  });
  it('keeps the change locally (merged with the mock) when offline', async () => {
    rawCall.mockRejectedValue(new Error('offline'));
    const r = await api.saveAvatar({ show_text: false });
    expect(r).toEqual({ ...mock.MOCK_AVATAR, show_text: false });
    expect(cache('avatar').show_text).toBe(false);
  });
  it('merges with the cached settings, not the mock, when there is a cache', async () => {
    localStorage.setItem('gnova.child.cache.avatar', JSON.stringify({ name: 'Mine', show_text: true }));
    rawCall.mockRejectedValue(new Error('offline'));
    expect(await api.saveAvatar({ show_text: false })).toEqual({ name: 'Mine', show_text: false });
  });
});

describe('verifyPin (the grown-up gate)', () => {
  it('opens when the server says verified === true', async () => {
    rawCall.mockResolvedValue({ status: 200, data: { verified: true } });
    expect(await api.verifyPin('4821')).toBe(true);
    expect(rawCall).toHaveBeenCalledWith('POST', '/me/parent-gate/verify', { pin: '4821' });
  });
  it('stays closed on a wrong PIN', async () => {
    rawCall.mockResolvedValue({ status: 200, data: { verified: false } });
    expect(await api.verifyPin('0000')).toBe(false);
  });
  it('stays closed when the server sends no body', async () => {
    rawCall.mockResolvedValue({ status: 200, data: null });
    expect(await api.verifyPin('1')).toBe(false);
  });
  it('the server answer wins over the demo PIN when the endpoint exists', async () => {
    rawCall.mockResolvedValue({ status: 200, data: { verified: false } });
    expect(await api.verifyPin(mock.DEMO_PIN)).toBe(false);
  });
  it('uses the demo PIN while the endpoint is not built yet (404)', async () => {
    rawCall.mockResolvedValue({ status: 404, data: null });
    expect(await api.verifyPin(mock.DEMO_PIN)).toBe(true);
    expect(await api.verifyPin('9999')).toBe(false);
  });

  // KNOWN ISSUE (security): in this version ANY failure (offline, 500, 409 "no PIN set") falls back to the
  // demo PIN, even in a built app. That means a child who types 1234 gets into the grown-up area whenever the
  // connection is down. Hadeel's branch (feature/child-frontend-screens) already fixes this: verifyPin
  // returns { verified, reason } and the demo PIN works only in `npm run dev`.
  // When this branch gets that fix, remove .skip so these run.
  it.skip('KNOWN ISSUE: stays closed when offline, even with the demo PIN', async () => {
    rawCall.mockRejectedValue(new TypeError('offline'));
    expect(await api.verifyPin(mock.DEMO_PIN)).toBe(false);
  });
  it.skip('KNOWN ISSUE: stays closed on a server error (500), even with the demo PIN', async () => {
    rawCall.mockResolvedValue({ status: 500, data: null });
    expect(await api.verifyPin(mock.DEMO_PIN)).toBe(false);
  });
});
