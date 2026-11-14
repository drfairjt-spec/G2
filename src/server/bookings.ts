import { db } from './db';
import { HttpError } from './access';
import { loadUser, safeJson } from './mappers';
import { getCurrentJalaliDateString, toEnglishDigits } from '../utils/shamsi';

/**
 * Bookings: checks for a new booking, its price, and the salon income an
 * accepted booking creates. Used by the /api/client-requests routes in server.ts.
 */

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;

/** A discounted slot this client claimed for exactly this artist, date and time. */
export function claimedSlotFor(clientId: string, targetId: string, date: unknown, time: unknown): any {
  if (!date || !time) return null;
  return db.prepare(`SELECT discounted_price FROM discounted_slots
                     WHERE status = 'claimed' AND claimed_by_client_id = ? AND artist_id = ? AND date = ? AND time = ?`)
    .get(clientId, targetId, date, time);
}

/** "1405/4/9" or Persian digits -> "1405/04/09", so dates compare as strings. */
export function normalizeShamsiDate(date: string): string {
  const parts = toEnglishDigits(String(date)).split('/');
  if (parts.length !== 3) return '';
  return `${parts[0]}/${parts[1].padStart(2, '0')}/${parts[2].padStart(2, '0')}`;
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
  const date = b.preferredDate ?? b.preferred_date;
  const time = b.preferredTime ?? b.preferred_time;
  if (!isText(date, 20) || !isText(time, 10)) throw new HttpError(400, 'تاریخ و ساعت نوبت را انتخاب کنید');
  if (normalizeShamsiDate(date) < normalizeShamsiDate(getCurrentJalaliDateString())) {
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
  const target = r ? (db.prepare('SELECT id, role, profile_json FROM users WHERE id = ?').get(r.target_id) as any) : null;
  const salonId = !target ? null : target.role === 'manager' ? target.id : safeJson<any>(target.profile_json, {}).managerId ?? null;
  const amount = Number(r?.price) || 0;
  if (!r || r.status !== 'accepted' || !salonId || amount <= 0) {
    db.prepare('DELETE FROM transactions WHERE id = ?').run(txId);
    return;
  }
  const isDiscounted = Boolean(claimedSlotFor(r.client_id, r.target_id, r.preferred_date, r.preferred_time));
  db.prepare(`
    INSERT INTO transactions (id, salon_id, direction, category, amount, date, description, related_staff_id, related_request_id)
    VALUES (?, ?, 'income', ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET amount = excluded.amount, date = excluded.date, category = excluded.category,
      description = excluded.description
  `).run(
    txId, salonId, isDiscounted ? 'درآمد نوبت تخفیف‌دار' : 'درآمد خدمات', amount,
    r.preferred_date || getCurrentJalaliDateString(),
    `نوبت ${r.service_type}`.slice(0, 300),
    target.role === 'manager' ? null : target.id,
    r.id,
  );
}
