import { afterEach, describe, expect, it, vi } from 'vitest';
import { newId } from './uuid.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const realCrypto = globalThis.crypto;

afterEach(() => vi.unstubAllGlobals());

describe('newId', () => {
  it('returns a version 4 uuid', () => {
    expect(newId()).toMatch(UUID_V4);
  });

  it('still works when crypto.randomUUID is missing (plain http on a local network address)', () => {
    vi.stubGlobal('crypto', { getRandomValues: (a) => realCrypto.getRandomValues(a) });
    const a = newId();
    const b = newId();
    expect(a).toMatch(UUID_V4);
    expect(b).toMatch(UUID_V4);
    expect(a).not.toBe(b);
  });
});
