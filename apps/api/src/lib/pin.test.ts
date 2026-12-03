import { newPinSchema } from '@workforce/validators';
import { describe, expect, it } from 'vitest';
import { hashPin, verifyPin } from './pin.ts';

describe('PIN hashing (Argon2id)', () => {
  it('verifies the right PIN only, with a fresh salt each time', async () => {
    const a = await hashPin('4821');
    const b = await hashPin('4821');
    expect(a).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('4821');
    expect(await verifyPin('4821', a)).toBe(true);
    expect(await verifyPin('4822', a)).toBe(false);
    expect(await verifyPin('4821', 'not-a-hash')).toBe(false);
  });
});

describe('new PIN rules', () => {
  it('accepts 4–6 digits that are not trivially guessable', () => {
    for (const ok of ['4821', '907153', '13579'])
      expect(newPinSchema.safeParse(ok).success).toBe(true);
    for (const bad of ['123', '1234567', '12a4', '0000', '1234', '987654', '111111']) {
      expect(newPinSchema.safeParse(bad).success).toBe(false);
    }
  });
});
