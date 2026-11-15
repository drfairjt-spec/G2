import express from 'express';
import { randomUUID } from 'crypto';
import { db } from './db';
import { HttpError } from './access';
import { requireActor } from './auth';
import { loadUser, saveUser } from './mappers';
import { normalizeShamsiDate } from './bookings';
import { getCurrentJalaliDateString } from '../utils/shamsi';

/**
 * Client reviews. A review is tied to one of the client's own bookings that
 * the artist or salon accepted and whose date has arrived, at most one per
 * booking. The reviewed profile's rating is recomputed from its reviews.
 */

export const reviewsRouter = express.Router();

/** Booking ids the client has already reviewed, for the "my bookings" list. */
export function reviewedBookingIds(clientId: string): Set<string> {
  const rows = db.prepare('SELECT booking_id FROM reviews WHERE reviewer_id = ? AND booking_id IS NOT NULL').all(clientId) as { booking_id: string }[];
  return new Set(rows.map(r => r.booking_id));
}

export function createReview(actorId: string, actorRole: string, body: any) {
  if (actorRole !== 'client') throw new HttpError(403, 'فقط مشتریان می‌توانند نظر ثبت کنند');
  const bookingId = typeof body?.bookingId === 'string' ? body.bookingId : '';
  const rating = body?.rating;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'امتیاز باید عددی از ۱ تا ۵ باشد');
  const comment = typeof body?.comment === 'string' ? body.comment.trim().slice(0, 1000) : '';

  const booking = db.prepare('SELECT * FROM client_requests WHERE id = ?').get(bookingId) as any;
  // Someone else's booking looks the same as a missing one.
  if (!booking || booking.client_id !== actorId) throw new HttpError(404, 'نوبت پیدا نشد');
  if (booking.status !== 'accepted') throw new HttpError(400, 'فقط برای نوبت‌های تأییدشده می‌توان نظر ثبت کرد');
  const date = normalizeShamsiDate(booking.preferred_date);
  if (!date || date > getCurrentJalaliDateString()) throw new HttpError(400, 'بعد از تاریخ نوبت می‌توانید نظر ثبت کنید');

  const reviewer = loadUser(actorId) as any;
  const id = `${booking.target_id}:${randomUUID()}`;
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM reviews WHERE booking_id = ?').get(booking.id)) {
      throw new HttpError(409, 'برای این نوبت قبلاً نظر ثبت کرده‌اید');
    }
    db.prepare(`INSERT INTO reviews (id, user_id, reviewer_name, reviewer_avatar, rating, comment, created_at, booking_id, reviewer_id)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, booking.target_id, reviewer?.name || 'مشتری', reviewer?.avatar ?? null, rating, comment || null,
        getCurrentJalaliDateString(), booking.id, actorId);
    const { avg } = db.prepare('SELECT AVG(rating) AS avg FROM reviews WHERE user_id = ?').get(booking.target_id) as { avg: number };
    const target = loadUser(booking.target_id);
    if (target) saveUser({ ...target, rating: Math.round(avg * 100) / 100 });
  })();
  return { id, rating, comment, bookingId: booking.id };
}

reviewsRouter.post('/api/reviews', requireActor, (req, res) => {
  res.status(201).json(createReview(req.actor!.id, req.actor!.role, req.body));
});
