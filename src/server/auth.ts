import './env';
import type express from 'express';
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import { db } from './db';
import { getSmsProvider } from './sms';
import { toEnglishDigits } from '../utils/shamsi';

/**
 * Authentication: phone number + one-time code (OTP) sent by SMS, then a
 * server-side session referenced by an httpOnly cookie.
 *
 * resolveActor() is the single place that decides who the caller is; every
 * protected route (CRM, finance, bookings, users, posts) goes through it.
 *
 * DEVELOPMENT MODE: until a real SMS provider is configured (SMS_PROVIDER),
 * codes are only printed to the server log, and outside production the fixed
 * code OTP_DEV_CODE (default "12345") is also accepted so demo accounts work.
 * Dev mode switches itself off as soon as a real provider is configured or
 * NODE_ENV=production. See docs/SMS_SETUP.md.
 */

export interface Actor {
  id: string;
  role: 'client' | 'artist' | 'manager' | 'service-staff';
  managerId?: string;
}

export const SESSION_COOKIE = 'legendin_session';
export const OTP_TTL_MS = 2 * 60_000;
export const OTP_RESEND_COOLDOWN_MS = 60_000;
export const OTP_MAX_PER_PHONE_PER_HOUR = 5;
export const OTP_MAX_PER_IP_PER_HOUR = 20;
export const OTP_MAX_ATTEMPTS = 5;
export const SESSION_TTL_MS = 30 * 24 * 60 * 60_000;

// Codes are short-lived, so a per-process secret is acceptable; set
// AUTH_SECRET to keep pending codes valid across restarts.
const OTP_SECRET = process.env.AUTH_SECRET || randomBytes(32).toString('hex');

/**
 * True while no real SMS provider is connected. Never in production, except a
 * public demo server that sets DEMO_MODE=true (fixed code, throwaway data).
 */
export function isOtpDevMode(): boolean {
  const allowed = process.env.NODE_ENV !== 'production' || process.env.DEMO_MODE === 'true';
  return allowed && getSmsProvider().name === 'log-only';
}

export function devOtpCode(): string {
  return process.env.OTP_DEV_CODE || '12345';
}

/**
 * Test-login shortcuts: with TEST_LOGIN=true, typing 111 / 112 / 113 logs
 * straight into a manager / artist / client account with no SMS code. Off by
 * default and NEVER safe on a public server (anyone who types 111 enters a
 * manager account), so it must be switched on explicitly for a test box.
 */
const TEST_LOGIN_ROLES: Record<string, { role: string; preferredId: string }> = {
  '111': { role: 'manager', preferredId: 'm1' },
  '112': { role: 'artist', preferredId: 'a1' },
  '113': { role: 'client', preferredId: 'c1' },
};

export function isTestLoginEnabled(): boolean {
  return process.env.TEST_LOGIN === 'true';
}

/** The user id a test-login shortcut maps to, or null if it is off or not a shortcut. */
export function testLoginTarget(rawPhone: unknown): string | null {
  if (!isTestLoginEnabled()) return null;
  const key = typeof rawPhone === 'string' ? toEnglishDigits(rawPhone).trim() : '';
  const entry = TEST_LOGIN_ROLES[key];
  if (!entry) return null;
  const preferred = db.prepare('SELECT id FROM users WHERE id = ? AND role = ?').get(entry.preferredId, entry.role) as { id: string } | undefined;
  if (preferred) return preferred.id;
  const any = db.prepare('SELECT id FROM users WHERE role = ? ORDER BY rowid LIMIT 1').get(entry.role) as { id: string } | undefined;
  return any?.id ?? null;
}

/**
 * Normalises Iranian mobile numbers to "09xxxxxxxxx".
 * Accepts Persian/Arabic digits, spaces, dashes and +98 / 0098 / 98 prefixes.
 * Returns null for anything that is not a valid mobile number.
 */
export function normalizePhone(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  let p = toEnglishDigits(input)
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\s\-()]/g, '');
  if (p.startsWith('+98')) p = '0' + p.slice(3);
  else if (p.startsWith('0098')) p = '0' + p.slice(4);
  else if (p.startsWith('98') && p.length === 12) p = '0' + p.slice(2);
  else if (p.startsWith('9') && p.length === 10) p = '0' + p;
  return /^09\d{9}$/.test(p) ? p : null;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const otpHash = (phone: string, code: string) => createHmac('sha256', OTP_SECRET).update(`${phone}:${code}`).digest('hex');

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export class AuthError extends Error {
  constructor(public status: number, message: string, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// OTP
// ---------------------------------------------------------------------------

export async function requestOtp(rawPhone: unknown, ip: string, now = Date.now()) {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new AuthError(400, 'شماره موبایل معتبر نیست (مثال: 09121234567)');

  // Housekeeping: drop old codes and expired sessions.
  db.prepare('DELETE FROM otp_codes WHERE created_at < ?').run(now - 24 * 60 * 60_000);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);

  const last = db
    .prepare('SELECT created_at FROM otp_codes WHERE phone = ? ORDER BY created_at DESC LIMIT 1')
    .get(phone) as { created_at: number } | undefined;
  if (last && now - last.created_at < OTP_RESEND_COOLDOWN_MS) {
    const wait = Math.ceil((OTP_RESEND_COOLDOWN_MS - (now - last.created_at)) / 1000);
    throw new AuthError(429, `لطفاً ${wait} ثانیه دیگر دوباره تلاش کنید`, { retryAfterSeconds: wait });
  }
  const hourAgo = now - 60 * 60_000;
  const perPhone = (db.prepare('SELECT COUNT(*) AS n FROM otp_codes WHERE phone = ? AND created_at > ?').get(phone, hourAgo) as any).n;
  if (perPhone >= OTP_MAX_PER_PHONE_PER_HOUR) throw new AuthError(429, 'تعداد درخواست کد برای این شماره بیش از حد مجاز است. یک ساعت دیگر تلاش کنید');
  const perIp = (db.prepare('SELECT COUNT(*) AS n FROM otp_codes WHERE ip = ? AND created_at > ?').get(ip, hourAgo) as any).n;
  if (perIp >= OTP_MAX_PER_IP_PER_HOUR) throw new AuthError(429, 'تعداد درخواست‌ها بیش از حد مجاز است. کمی بعد تلاش کنید');

  const devMode = isOtpDevMode();
  const code = devMode ? devOtpCode() : String(randomInt(10_000, 100_000));
  db.prepare('INSERT INTO otp_codes (id, phone, code_hash, expires_at, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), phone, otpHash(phone, code), now + OTP_TTL_MS, ip, now);

  const sms = getSmsProvider();
  const text = `کد ورود شما به لجندین: ${code}\nاین کد را در اختیار دیگران قرار ندهید.`;
  await (sms.sendOtp ? sms.sendOtp(phone, code, text) : sms.send(phone, text));

  const isRegistered = Boolean(db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone));
  return {
    phone,
    isRegistered,
    expiresInSeconds: OTP_TTL_MS / 1000,
    resendInSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
    // Only ever present in development, where the code is a known constant.
    ...(devMode ? { devMode: true, devCode: code } : {}),
  };
}

/**
 * Checks a code without consuming it on success, so the caller can still
 * reject an incomplete registration and let the user retry with the same code.
 * Returns a function that consumes the code.
 */
export function checkOtp(rawPhone: unknown, rawCode: unknown, now = Date.now()): { phone: string; consume: () => void } {
  const phone = normalizePhone(rawPhone);
  const code = typeof rawCode === 'string' ? toEnglishDigits(rawCode).trim() : '';
  if (!phone) throw new AuthError(400, 'شماره موبایل معتبر نیست');
  if (!/^\d{5}$/.test(code)) throw new AuthError(400, 'کد تأیید باید ۵ رقم باشد');

  // Development only: the fixed demo code works without requesting one first,
  // so one-click demo logins never hit the resend cooldown.
  if (isOtpDevMode() && code === devOtpCode()) {
    return {
      phone,
      consume: () =>
        db.prepare('UPDATE otp_codes SET consumed_at = ? WHERE phone = ? AND consumed_at IS NULL').run(now, phone),
    };
  }

  const row = db
    .prepare(
      `SELECT * FROM otp_codes WHERE phone = ? AND consumed_at IS NULL AND expires_at > ?
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(phone, now) as any;
  if (!row) throw new AuthError(400, 'کد منقضی شده یا درخواست نشده است. دوباره کد بگیرید');
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    db.prepare('UPDATE otp_codes SET consumed_at = ? WHERE id = ?').run(now, row.id);
    throw new AuthError(429, 'تعداد تلاش‌های ناموفق زیاد بود. دوباره کد بگیرید');
  }
  if (!safeEqualHex(row.code_hash, otpHash(phone, code))) {
    db.prepare('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?').run(row.id);
    const left = OTP_MAX_ATTEMPTS - row.attempts - 1;
    throw new AuthError(400, left > 0 ? `کد وارد شده اشتباه است (${left} تلاش باقی مانده)` : 'کد اشتباه است. دوباره کد بگیرید');
  }
  return {
    phone,
    consume: () => db.prepare('UPDATE otp_codes SET consumed_at = ? WHERE id = ?').run(now, row.id),
  };
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export function createSession(userId: string, now = Date.now()): string {
  const token = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(sha256(token), userId, now + SESSION_TTL_MS, now);
  return token;
}

export function destroySession(token: string | undefined) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
}

export function readSessionToken(req: express.Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

export function setSessionCookie(res: express.Response, token: string) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}${secure}`,
  );
}

export function clearSessionCookie(res: express.Response) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
}

export function resolveActor(req: express.Request): Actor | null {
  const token = readSessionToken(req);
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.role, u.profile_json FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(sha256(token), Date.now()) as any;
  if (!row) return null;
  let managerId: string | undefined;
  try {
    managerId = JSON.parse(row.profile_json || '{}').managerId;
  } catch {
    /* ignore malformed profile */
  }
  return { id: row.id, role: row.role, managerId };
}

/** The salon (tenant) id for an actor: a manager owns the salon with their own id. */
export function salonIdOf(actor: Actor): string | null {
  return actor.role === 'manager' ? actor.id : null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      actor?: Actor;
      salonId?: string;
    }
  }
}

/** Middleware: only salon managers; sets req.salonId from the actor, never from input. */
export function requireSalonManager(req: express.Request, res: express.Response, next: express.NextFunction) {
  const actor = resolveActor(req);
  if (!actor) return res.status(401).json({ error: 'ابتدا وارد حساب کاربری شوید' });
  const salonId = salonIdOf(actor);
  if (!salonId) return res.status(403).json({ error: 'این بخش فقط برای مدیران سالن است' });
  req.actor = actor;
  req.salonId = salonId;
  next();
}

export function requireActor(req: express.Request, res: express.Response, next: express.NextFunction) {
  const actor = resolveActor(req);
  if (!actor) return res.status(401).json({ error: 'ابتدا وارد حساب کاربری شوید' });
  req.actor = actor;
  next();
}
