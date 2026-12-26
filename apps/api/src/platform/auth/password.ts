import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(argon2);

// Rekomendasi minimum OWASP untuk Argon2id: 19 MiB, 2 iterasi, 1 thread.
const PARAMS = { memory: 19_456, passes: 2, parallelism: 1 };

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await compute(password, salt, PARAMS, 32);
  const { memory, passes, parallelism } = PARAMS;
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${encode(salt)}$${encode(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([\w+/]+)\$([\w+/]+)$/.exec(stored);
  if (!match) throw new Error('Format hash password tidak dikenal');
  const [, memory, passes, parallelism, salt, hash] = match;
  const expected = Buffer.from(hash!, 'base64');
  const actual = await compute(
    password,
    Buffer.from(salt!, 'base64'),
    { memory: Number(memory), passes: Number(passes), parallelism: Number(parallelism) },
    expected.length,
  );
  return timingSafeEqual(actual, expected);
}

/** Password acak untuk akun baru atau reset; pemiliknya wajib menggantinya. */
export function temporaryPassword(): string {
  return randomBytes(12).toString('base64url');
}

/** Alasan penolakan, atau undefined bila password memenuhi aturan. */
export function passwordProblem(password: string, username: string): string | undefined {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password minimal ${PASSWORD_MIN_LENGTH} karakter`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Password maksimal ${PASSWORD_MAX_LENGTH} karakter`;
  }
  if (password.toLowerCase().includes(username.toLowerCase())) {
    return 'Password tidak boleh memuat username';
  }
  if (new Set(password).size < 5) return 'Password terlalu mudah ditebak';
  return undefined;
}

function compute(password: string, nonce: Buffer, params: typeof PARAMS, tagLength: number) {
  // NFKC membuat karakter yang sama dari keyboard berbeda menghasilkan hash yang sama.
  return derive('argon2id', { message: password.normalize('NFKC'), nonce, tagLength, ...params });
}

function encode(value: Buffer): string {
  return value.toString('base64').replace(/=+$/, '');
}
