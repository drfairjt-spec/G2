import { randomUUID } from 'crypto';
import { db } from './db';
import { HttpError } from './access';
import { loadUser } from './mappers';
import type { Actor } from './auth';

/**
 * Who may use the AI assistant, and how often. Every message is a paid Gemini
 * call, so the server enforces what the UI shows: clients need an active VIP
 * subscription, and every account has an hourly cap (security finding
 * 6a8253b3: before, any signed-in account could call it without limit).
 */

const HOUR_MS = 60 * 60_000;

export function chatHourlyLimit(): number {
  const n = Number(process.env.CHAT_HOURLY_LIMIT);
  return Number.isInteger(n) && n > 0 ? n : 30;
}

/** Throws 403 for clients without active VIP and 429 past the hourly cap; otherwise records one use and returns its id. */
export function admitChatRequest(actor: Actor, now = Date.now()): string {
  if (actor.role === 'client') {
    // mapUserRow already reports isVip=false once vipUntil has passed.
    const user = loadUser(actor.id) as { isVip?: boolean } | null;
    if (!user?.isVip) throw new HttpError(403, 'دستیار هوشمند برای مشتریان با اشتراک VIP فعال است');
  }
  const usageId = randomUUID();
  db.transaction(() => {
    db.prepare('DELETE FROM ai_usage WHERE created_at < ?').run(now - 24 * HOUR_MS);
    const used = (db.prepare('SELECT COUNT(*) AS n FROM ai_usage WHERE user_id = ? AND created_at > ?')
      .get(actor.id, now - HOUR_MS) as { n: number }).n;
    if (used >= chatHourlyLimit()) {
      throw new HttpError(429, 'تعداد پیام‌های دستیار در این ساعت به سقف رسیده است. کمی بعد دوباره تلاش کنید');
    }
    db.prepare('INSERT INTO ai_usage (id, user_id, created_at) VALUES (?, ?, ?)').run(usageId, actor.id, now);
  })();
  return usageId;
}

/*
 * Availability. Gemini may be unreachable from the production network (e.g.
 * from Iran) or not configured. After a failed call the assistant is marked
 * down for DOWN_MS so users get a clear message at once instead of waiting on
 * a timeout every time; the UI reads /api/chat/status to show it up front.
 */
const DOWN_MS = 10 * 60_000;
let downUntil = 0;

export type AssistantStatus = { available: true } | { available: false; reason: 'not-configured' | 'unreachable' };

export function assistantStatus(now = Date.now()): AssistantStatus {
  if (!process.env.GEMINI_API_KEY) return { available: false, reason: 'not-configured' };
  if (now < downUntil) return { available: false, reason: 'unreachable' };
  return { available: true };
}

export function markAssistantDown(now = Date.now()) { downUntil = now + DOWN_MS; }
export function markAssistantUp() { downUntil = 0; }

export const ASSISTANT_UNAVAILABLE = 'دستیار هوشمند در حال حاضر در دسترس نیست. لطفاً کمی بعد دوباره تلاش کنید';

/** Throws 503 when the assistant is not available; call before admitChatRequest so it costs no quota. */
export function assertAssistantAvailable(now = Date.now()) {
  if (!assistantStatus(now).available) throw new HttpError(503, ASSISTANT_UNAVAILABLE);
}

/** Gives back the hourly allowance used by a request whose Gemini call failed. */
export function refundChatRequest(usageId: string) {
  db.prepare('DELETE FROM ai_usage WHERE id = ?').run(usageId);
}

/**
 * Whether a failed Gemini call means the service is unusable for everyone
 * (network block, timeout, region refusal, provider outage or quota), as
 * opposed to a problem with this one request (other 4xx). Only the first kind
 * pauses the assistant, so one user cannot switch it off for all.
 */
export function isServiceFailure(err: unknown): boolean {
  const status = Number((err as { status?: unknown })?.status);
  if (!Number.isFinite(status) || status === 0) return true; // no HTTP answer: network, DNS, timeout
  if (status === 403 || status === 429) return true;          // region refusal, quota
  return status >= 500;
}
