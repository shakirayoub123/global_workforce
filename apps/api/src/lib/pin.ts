import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Worker PIN hashing with Argon2id (plan §11), using Node's built-in `crypto.argon2`
 * (Node ≥ 24.7), so no native dependency. Parameters follow OWASP's Argon2id
 * minimum: 19 MiB memory, 2 passes, 1 lane. Stored in the standard PHC string format:
 *   $argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>   (unpadded base64)
 */
const PARAMS = { memory: 19_456, passes: 2, parallelism: 1, tagLength: 32 };

function derive(
  pin: string,
  salt: Buffer,
  p: { memory: number; passes: number; parallelism: number; tagLength: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', { message: pin, nonce: salt, ...p }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

const b64 = (buf: Buffer) => buf.toString('base64').replace(/=+$/, '');

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(pin, salt, PARAMS);
  const { memory: m, passes: t, parallelism: p } = PARAMS;
  return `$argon2id$v=19$m=${m},t=${t},p=${p}$${b64(salt)}$${b64(hash)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

/** Constant-time check of a PIN against a stored hash. False for malformed hashes. */
export async function verifyPin(pin: string, stored: string): Promise<boolean> {
  const match = PHC.exec(stored);
  if (!match) return false;
  const [, m, t, p, salt, hash] = match;
  const expected = Buffer.from(hash!, 'base64');
  const actual = await derive(pin, Buffer.from(salt!, 'base64'), {
    memory: Number(m),
    passes: Number(t),
    parallelism: Number(p),
    tagLength: expected.length,
  });
  return timingSafeEqual(actual, expected);
}

let dummyHash: Promise<string> | undefined;

/** Spends the same time as a real check, so unknown employee codes aren't faster to reject. */
export async function verifyPinDummy(pin: string): Promise<void> {
  dummyHash ??= hashPin('000000');
  await verifyPin(pin, await dummyHash);
}
