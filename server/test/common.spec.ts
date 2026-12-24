import { randomBytes } from 'crypto';
import { mapWithLimit } from '../src/common/limit';
import { sign, verify } from '../src/common/signed-value';
import { TokenCipher } from '../src/common/token-cipher';
import { backoffMs } from '../src/realtime/backoff';

describe('TokenCipher', () => {
  const cipher = new TokenCipher(randomBytes(32));

  it('round-trips a refresh token', () => {
    const enc = cipher.encrypt('1//0g-refresh-token');
    expect(enc).not.toContain('refresh-token');
    expect(cipher.decrypt(enc)).toBe('1//0g-refresh-token');
  });

  it('uses a fresh IV every time', () => {
    expect(cipher.encrypt('same')).not.toBe(cipher.encrypt('same'));
  });

  it('rejects tampered ciphertext and the wrong key', () => {
    const enc = cipher.encrypt('secret');
    const parts = enc.split('.');
    parts[3] = Buffer.from('xxxxxx').toString('base64url');
    expect(() => cipher.decrypt(parts.join('.'))).toThrow();
    expect(() => new TokenCipher(randomBytes(32)).decrypt(enc)).toThrow();
  });

  it('refuses keys that are not 32 bytes', () => {
    expect(() => new TokenCipher(randomBytes(16))).toThrow();
  });
});

describe('signed values', () => {
  const secret = 'x'.repeat(40);
  it('verifies what it signed', () => {
    expect(verify(sign({ uid: 'u1' }, secret, 60), secret)).toMatchObject({ uid: 'u1' });
  });
  it('rejects a changed body, a wrong secret and an expired value', () => {
    const v = sign({ uid: 'u1' }, secret, 60);
    const forged = Buffer.from(JSON.stringify({ uid: 'admin', exp: 9999999999 })).toString('base64url') + '.' + v.split('.')[1];
    expect(verify(forged, secret)).toBeNull();
    expect(verify(v, 'y'.repeat(40))).toBeNull();
    expect(verify(sign({ uid: 'u1' }, secret, 60, 0), secret)).toBeNull();
    expect(verify(undefined, secret)).toBeNull();
    expect(verify('garbage', secret)).toBeNull();
  });
});

describe('mapWithLimit', () => {
  it('never runs more than the limit at once and keeps order', async () => {
    let inFlight = 0;
    let peak = 0;
    const out = await mapWithLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return n * 2;
    });
    expect(peak).toBe(3);
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
  });
});

describe('backoff', () => {
  it('steps 1, 2, 5, then 10 minutes', () => {
    expect([0, 1, 2, 3, 4, 9].map(backoffMs)).toEqual([0, 60_000, 120_000, 300_000, 600_000, 600_000]);
  });
});
