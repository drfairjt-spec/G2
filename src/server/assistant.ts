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

/** Throws 403 for clients without active VIP and 429 past the hourly cap; otherwise records one use. */
export function admitChatRequest(actor: Actor, now = Date.now()): void {
  if (actor.role === 'client') {
    // mapUserRow already reports isVip=false once vipUntil has passed.
    const user = loadUser(actor.id) as { isVip?: boolean } | null;
    if (!user?.isVip) throw new HttpError(403, 'دستیار هوشمند برای مشتریان با اشتراک VIP فعال است');
  }
  db.transaction(() => {
    db.prepare('DELETE FROM ai_usage WHERE created_at < ?').run(now - 24 * HOUR_MS);
    const used = (db.prepare('SELECT COUNT(*) AS n FROM ai_usage WHERE user_id = ? AND created_at > ?')
      .get(actor.id, now - HOUR_MS) as { n: number }).n;
    if (used >= chatHourlyLimit()) {
      throw new HttpError(429, 'تعداد پیام‌های دستیار در این ساعت به سقف رسیده است. کمی بعد دوباره تلاش کنید');
    }
    db.prepare('INSERT INTO ai_usage (id, user_id, created_at) VALUES (?, ?, ?)').run(randomUUID(), actor.id, now);
  })();
}
