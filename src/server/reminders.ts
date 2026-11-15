import { db } from './db';
import { getSmsProvider } from './sms';
import { normalizeShamsiDate } from './bookings';
import { gregorianToJalali, toPersianDigits } from '../utils/shamsi';

/**
 * Appointment reminder SMS. Between REMIND_FROM_HOUR and REMIND_TO_HOUR Tehran
 * time, every accepted booking for tomorrow gets one reminder to the client's
 * phone. reminder_sent_at makes it once per booking.
 *
 * KAVENEGAR_REMINDER_TEMPLATE  optional verify template (src/server/sms.ts).
 * REMINDERS_DISABLED=true      turns the schedule off.
 */

const REMIND_FROM_HOUR = 10;
const REMIND_TO_HOUR = 20;

/** Tehran wall clock for `now`: Jalali date of tomorrow, and the hour. */
export function tehranClock(now: Date): { today: string; tomorrow: string; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Tehran', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23',
    }).formatToParts(now).map(p => [p.type, p.value]),
  );
  const jalali = (y: number, m: number, d: number) => {
    const g = new Date(Date.UTC(y, m - 1, d)); // d + 1 rolls over months and years
    const [jy, jm, jd] = gregorianToJalali(g.getUTCFullYear(), g.getUTCMonth() + 1, g.getUTCDate());
    return `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`;
  };
  const [y, m, d] = [Number(parts.year), Number(parts.month), Number(parts.day)];
  return { today: jalali(y, m, d), tomorrow: jalali(y, m, d + 1), hour: Number(parts.hour) % 24 };
}

export interface ReminderInfo { date: string; time: string; place: string; service?: string | null }

export function reminderText(r: ReminderInfo): string {
  const service = r.service ? `${r.service} ` : '';
  return `لجندین: یادآوری نوبت ${service}فردا ${toPersianDigits(r.date)} ساعت ${toPersianDigits(r.time)} در ${r.place}. برای لغو به بخش نوبت‌های من بروید.`;
}

interface DueRow {
  id: string; preferred_date: string; preferred_time: string | null; service_type: string | null;
  phone: string | null; target_name: string | null;
}

/** Sends tomorrow's reminders if `now` is inside the sending window. */
export async function runReminders(now = new Date()): Promise<{ sent: number; failed: number }> {
  const { tomorrow, hour } = tehranClock(now);
  if (hour < REMIND_FROM_HOUR || hour >= REMIND_TO_HOUR) return { sent: 0, failed: 0 };
  const rows = (db.prepare(`
    SELECT r.id, r.preferred_date, r.preferred_time, r.service_type, c.phone, t.name AS target_name
    FROM client_requests r
    JOIN users c ON c.id = r.client_id
    LEFT JOIN users t ON t.id = r.target_id
    WHERE r.status = 'accepted' AND r.reminder_sent_at IS NULL`).all() as DueRow[])
    .filter(r => r.phone && normalizeShamsiDate(r.preferred_date) === tomorrow);

  const sms = getSmsProvider();
  const claim = db.prepare('UPDATE client_requests SET reminder_sent_at = ? WHERE id = ? AND reminder_sent_at IS NULL');
  const release = db.prepare('UPDATE client_requests SET reminder_sent_at = NULL WHERE id = ?');
  let sent = 0;
  let failed = 0;
  for (const r of rows) {
    // Claim first so two server processes never both send the same reminder.
    if (claim.run(now.getTime(), r.id).changes !== 1) continue;
    const info: ReminderInfo = { date: tomorrow, time: r.preferred_time || '', place: r.target_name || 'سالن', service: r.service_type };
    try {
      if (sms.sendReminder) await sms.sendReminder(r.phone!, info, reminderText(info));
      else await sms.send(r.phone!, reminderText(info));
      sent++;
    } catch (err) {
      release.run(r.id); // the next hourly run retries it
      console.error('[reminders] send failed for booking', r.id, (err as Error).message);
      failed++;
    }
  }
  if (sent || failed) console.log(`[reminders] sent ${sent}, failed ${failed}`);
  return { sent, failed };
}

/** Checks hourly; each booking is reminded once, inside the daytime window. */
export function scheduleReminders(): NodeJS.Timeout | null {
  if (process.env.REMINDERS_DISABLED === 'true') return null;
  const tick = () => { runReminders().catch(err => console.error('[reminders] run failed:', err)); };
  tick();
  const timer = setInterval(tick, 60 * 60_000);
  timer.unref();
  return timer;
}
