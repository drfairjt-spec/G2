import { db } from './db';
import { HttpError } from './access';
import { loadUser, safeJson } from './mappers';
import { getCurrentJalaliDateString, toEnglishDigits } from '../utils/shamsi';

/**
 * Bookings: checks for a new booking, its price, and the salon income an
 * accepted booking creates. Used by the /api/client-requests routes in server.ts.
 */

/** A discounted slot this client claimed for exactly this artist, date and time. */
export function claimedSlotFor(clientId: string, targetId: string, date: unknown, time: unknown): any {
  if (!date || !time) return null;
  return db.prepare(`SELECT discounted_price FROM discounted_slots
                     WHERE status = 'claimed' AND claimed_by_client_id = ? AND artist_id = ? AND date = ? AND time = ?`)
    .get(clientId, targetId, date, time);
}

/**
 * "1405/4/9" or Persian digits -> "1405/04/09", so dates compare as strings.
 * Returns "" for anything that is not a plausible Shamsi date.
 */
export function normalizeShamsiDate(date: unknown): string {
  if (typeof date !== 'string') return '';
  const m = toEnglishDigits(date.trim()).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!m) return '';
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  return `${m[1]}/${m[2].padStart(2, '0')}/${m[3].padStart(2, '0')}`;
}

/** "HH:MM", 24-hour. */
export function isSlotTime(time: unknown): time is string {
  return typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

/**
 * Checks for a new booking: the target exists, matches its type and accepts
 * bookings; the date is not in the past; and the slot is still free. The
 * browser checks the same things, but only against its own (possibly stale) data.
 */
export function assertBookable(targetId: string, targetType: string, clientId: string, b: any) {
  if (targetId === clientId) throw new HttpError(400, 'امکان رزرو نوبت برای خودتان وجود ندارد');
  const target = loadUser(targetId) as any;
  const expectedRole = targetType === 'salon' ? ['manager'] : ['artist', 'service-staff'];
  if (!target || !expectedRole.includes(target.role)) throw new HttpError(400, 'آرتیست یا سالن انتخاب‌شده نامعتبر است');
  if (target.acceptingRequests === false) throw new HttpError(409, 'این آرتیست یا سالن در حال حاضر نوبت نمی‌پذیرد');
  // Bookings are stored with the normalised date, so the clash check below
  // cannot be dodged by writing "1405/9/1" for "1405/09/01".
  const date = normalizeShamsiDate(b.preferredDate ?? b.preferred_date);
  const time = b.preferredTime ?? b.preferred_time;
  if (!date || !isSlotTime(time)) throw new HttpError(400, 'تاریخ و ساعت نوبت را انتخاب کنید');
  if (date < normalizeShamsiDate(getCurrentJalaliDateString())) {
    throw new HttpError(400, 'تاریخ نوبت گذشته است');
  }
  const clash = db.prepare(`SELECT 1 FROM client_requests WHERE target_id = ? AND preferred_date = ? AND preferred_time = ?
                            AND status IN ('pending', 'accepted')`).get(targetId, date, time);
  if (clash) throw new HttpError(409, 'این زمان قبلاً رزرو شده است؛ لطفاً ساعت دیگری انتخاب کنید');
}

export const BOOKING_INCOME_PREFIX = 'booking-income-';

/**
 * Keeps the salon ledger in step with a booking: an accepted booking with a
 * price has exactly one income row (id "booking-income-<request id>"); any
 * other state has none, so cancelling or declining removes it again. The
 * salon is the booked salon, or the booked artist's salon; an independent
 * artist has no salon ledger. Before, accepting a booking never created
 * income, so Finance and CRM showed different revenue.
 */
export function syncBookingIncome(requestId: string) {
  const txId = BOOKING_INCOME_PREFIX + requestId;
  const r = db.prepare('SELECT * FROM client_requests WHERE id = ?').get(requestId) as any;
  const amount = Number(r?.price) || 0;
  if (!r || r.status !== 'accepted' || amount <= 0) {
    db.prepare('DELETE FROM transactions WHERE id = ?').run(txId);
    return;
  }
  // The income belongs to the salon that earned it: once the row exists its
  // salon and artist never change, even if the artist later moves on.
  const row = db.prepare('SELECT salon_id, related_staff_id FROM transactions WHERE id = ?').get(txId) as any;
  let salonId: string | null = row?.salon_id ?? null;
  let staffId: string | null = row ? row.related_staff_id : null;
  if (!row) {
    const target = db.prepare('SELECT id, role, profile_json FROM users WHERE id = ?').get(r.target_id) as any;
    if (!target) return;
    salonId = target.role === 'manager' ? target.id : safeJson<any>(target.profile_json, {}).managerId ?? null;
    staffId = target.role === 'manager' ? null : target.id;
    if (!salonId) return; // an independent artist has no salon ledger
  }
  const isDiscounted = Boolean(claimedSlotFor(r.client_id, r.target_id, r.preferred_date, r.preferred_time));
  db.prepare(`
    INSERT INTO transactions (id, salon_id, direction, category, amount, date, description, related_staff_id, related_request_id)
    VALUES (?, ?, 'income', ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET direction = 'income', amount = excluded.amount, date = excluded.date,
      category = excluded.category, description = excluded.description, related_request_id = excluded.related_request_id
  `).run(
    txId, salonId, isDiscounted ? 'درآمد نوبت تخفیف‌دار' : 'درآمد خدمات', amount,
    r.preferred_date || getCurrentJalaliDateString(),
    `نوبت ${r.service_type}`.slice(0, 300),
    staffId,
    r.id,
  );
}
