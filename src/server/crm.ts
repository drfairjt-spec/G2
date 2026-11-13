/**
 * CRM engine — pure functions, no database access, so they can be unit-tested.
 *
 * Method: RFM lifecycle segmentation (Recency, Frequency, Monetary) combined
 * with visit-cycle prediction and a points-based loyalty programme. For a
 * service business like a salon this is the highest-leverage CRM approach:
 * revenue is driven by repeat visits, so the job of the CRM is to
 *   1. know each client (360° profile: history, spend, preferred artist, notes),
 *   2. detect who is drifting away *before* they are lost (visit-cycle overdue,
 *      at-risk segment), and
 *   3. tell the salon the next best action per client/segment, and reward
 *      loyalty so clients come back.
 *
 * Thresholds are fixed (not quintiles) because a single salon has tens to a
 * few hundred clients, where quintiles are unstable. They assume a typical
 * beauty-service cycle of 4–8 weeks.
 */
import { gregorianToJalali, jalaliToGregorian, toEnglishDigits } from '../utils/shamsi';

export type Segment =
  | 'champions'
  | 'loyal'
  | 'new'
  | 'promising'
  | 'at_risk'
  | 'hibernating'
  | 'lost'
  | 'prospect';

export const SEGMENTS: Record<Segment, { label: string; action: string; template: string }> = {
  champions: {
    label: 'مشتریان طلایی',
    action: 'قدردانی ویژه، دسترسی زودهنگام به نوبت‌ها و دعوت به برنامه معرفی دوستان',
    template: '{name} عزیز، شما از ارزشمندترین مشتریان {salon} هستید 💛 به پاس همراهی‌تان، نوبت بعدی شما با هدیه ویژه همراه است.',
  },
  loyal: {
    label: 'مشتریان وفادار',
    action: 'پیشنهاد خدمات مکمل (Cross-sell) و یادآوری امتیازهای باشگاه مشتریان',
    template: '{name} عزیز، {points} امتیاز در باشگاه مشتریان {salon} دارید. برای خدمات مکمل این ماه ۱۰٪ تخفیف درنظر گرفته‌ایم.',
  },
  new: {
    label: 'مشتریان جدید',
    action: 'پیام خوشامد، دریافت بازخورد اولین تجربه و پیشنهاد رزرو نوبت دوم',
    template: '{name} عزیز، از اولین حضورتان در {salon} سپاسگزاریم 🌸 نظرتان برای ما مهم است. نوبت دوم شما با ۱۰٪ تخفیف آماده است.',
  },
  promising: {
    label: 'مشتریان امیدوارکننده',
    action: 'یادآوری زمان مناسب ترمیم/تمدید خدمت و پیشنهاد بسته چندجلسه‌ای',
    template: '{name} عزیز، زمان مناسب برای ترمیم خدمت قبلی‌تان نزدیک است. برای رزرو نوبت در {salon} همین حالا اقدام کنید.',
  },
  at_risk: {
    label: 'در معرض ریزش',
    action: 'تماس شخصی مدیر، پیشنهاد بازگشت (Win-back) با تخفیف محدود و پرسیدن علت غیبت',
    template: '{name} عزیز، دلمان برایتان تنگ شده! 💐 تا پایان هفته ۲۰٪ تخفیف بازگشت در {salon} برای شما فعال است.',
  },
  hibernating: {
    label: 'کم‌فعال',
    action: 'معرفی خدمات و آرتیست‌های جدید و پیشنهاد زمان‌های تخفیف‌دار (نوبت‌های خالی)',
    template: '{name} عزیز، خدمات و آرتیست‌های تازه‌ای به {salon} اضافه شده‌اند. نوبت‌های تخفیف‌دار این هفته را از دست ندهید.',
  },
  lost: {
    label: 'ازدست‌رفته',
    action: 'یک پیام بازگشت با پیشنهاد قوی؛ در صورت عدم پاسخ، کاهش تماس‌ها',
    template: '{name} عزیز، مدتی است شما را در {salon} ندیده‌ایم. یک هدیه بازگشت ویژه برایتان کنار گذاشته‌ایم.',
  },
  prospect: {
    label: 'مشتری بالقوه',
    action: 'پیگیری درخواست‌های باز و تبدیل به اولین نوبت قطعی',
    template: '{name} عزیز، درخواست شما در {salon} ثبت شده است. برای قطعی کردن اولین نوبت با ما در تماس باشید.',
  },
};

export const POINTS_PER_TOMAN = 1 / 100_000; // 1 point per 100,000 Toman spent

export const LOYALTY_TIERS = [
  { min: 400, label: 'الماس' },
  { min: 150, label: 'طلایی' },
  { min: 50, label: 'نقره‌ای' },
  { min: 0, label: 'برنزی' },
] as const;

export interface CrmRequest {
  id: string;
  clientId: string;
  targetId: string;
  serviceType: string;
  serviceId?: string | null;
  preferredDate: string; // Shamsi
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  price?: number | null;
}

export interface CustomerMetrics {
  clientId: string;
  totalVisits: number;
  visitsLast365: number;
  lifetimeSpend: number;
  spendLast365: number;
  firstVisit?: string;
  lastVisit?: string;
  daysSinceLastVisit?: number;
  avgVisitIntervalDays?: number;
  nextVisitDue?: string;
  rebookingOverdue: boolean;
  upcomingBookings: number;
  openRequests: number;
  cancellations: number;
  cancellationRate: number;
  favoriteService?: string;
  favoriteArtistId?: string;
  r: number;
  f: number;
  m: number;
  segment: Segment;
  pointsEarned: number;
}

// ---------------------------------------------------------------------------
// Date helpers (Shamsi strings in the codebase may use Persian digits and may
// or may not be zero-padded, so always parse instead of comparing strings).
// ---------------------------------------------------------------------------

export function parseShamsi(s: string | undefined | null): Date | null {
  if (!s) return null;
  const parts = toEnglishDigits(String(s)).trim().split(/[/-]/).map(n => parseInt(n, 10));
  if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return null;
  const [jy, jm, jd] = parts;
  if (jm < 1 || jm > 12 || jd < 1 || jd > 31) return null;
  const [gy, gm, gd] = jalaliToGregorian(jy, jm, jd);
  return new Date(Date.UTC(gy, gm - 1, gd));
}

export function formatShamsi(d: Date): string {
  const [y, m, dd] = gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  return `${y}/${String(m).padStart(2, '0')}/${String(dd).padStart(2, '0')}`;
}

export function todayUtc(now = new Date()): Date {
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

const DAY = 86_400_000;
const daysBetween = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

export function scoreRecency(days: number | undefined): number {
  if (days === undefined) return 0;
  if (days <= 30) return 5;
  if (days <= 60) return 4;
  if (days <= 90) return 3;
  if (days <= 180) return 2;
  return 1;
}

export function scoreFrequency(visitsLast365: number): number {
  if (visitsLast365 >= 8) return 5;
  if (visitsLast365 >= 5) return 4;
  if (visitsLast365 >= 3) return 3;
  if (visitsLast365 === 2) return 2;
  return visitsLast365 >= 1 ? 1 : 0;
}

export function scoreMonetary(spendLast365: number): number {
  if (spendLast365 >= 20_000_000) return 5;
  if (spendLast365 >= 10_000_000) return 4;
  if (spendLast365 >= 5_000_000) return 3;
  if (spendLast365 >= 2_000_000) return 2;
  return spendLast365 > 0 ? 1 : 0;
}

export function classify(r: number, f: number, totalVisits: number): Segment {
  if (totalVisits === 0) return 'prospect';
  if (r >= 4 && f >= 4) return 'champions';
  if (r >= 3 && f >= 3) return 'loyal';
  if (r <= 2 && f >= 3) return 'at_risk';
  if (r >= 4 && totalVisits === 1) return 'new';
  if (r >= 3) return 'promising';
  if (r === 2) return 'hibernating';
  return 'lost';
}

export function loyaltyTier(points: number): string {
  return LOYALTY_TIERS.find(t => points >= t.min)!.label;
}

function mostCommon(values: (string | undefined | null)[]): string | undefined {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) || 0) + 1);
  let best: string | undefined;
  let bestN = 0;
  for (const [v, n] of counts) if (n > bestN) { best = v; bestN = n; }
  return best;
}

/**
 * Computes metrics for one client from the salon's requests for that client.
 * `priceOf` resolves a price when a request has none (requests created from
 * the marketplace UI do not carry a price; the service catalogue does).
 */
export function computeCustomerMetrics(
  clientId: string,
  requests: CrmRequest[],
  priceOf: (r: CrmRequest) => number,
  today: Date = todayUtc(),
): CustomerMetrics {
  const dated = requests.map(r => ({ r, date: parseShamsi(r.preferredDate) }));

  const visits = dated
    .filter(x => x.r.status === 'accepted' && x.date && x.date.getTime() <= today.getTime())
    .sort((a, b) => a.date!.getTime() - b.date!.getTime());

  const upcomingBookings = dated.filter(
    x => x.r.status === 'accepted' && x.date && x.date.getTime() > today.getTime(),
  ).length;
  const openRequests = requests.filter(r => r.status === 'pending').length;
  const cancellations = requests.filter(r => r.status === 'cancelled').length;

  const yearAgo = today.getTime() - 365 * DAY;
  const recent = visits.filter(v => v.date!.getTime() >= yearAgo);

  const lifetimeSpend = visits.reduce((s, v) => s + Math.max(0, priceOf(v.r)), 0);
  const spendLast365 = recent.reduce((s, v) => s + Math.max(0, priceOf(v.r)), 0);

  const first = visits[0]?.date ?? undefined;
  const last = visits[visits.length - 1]?.date ?? undefined;
  const daysSinceLastVisit = last ? daysBetween(last, today) : undefined;

  let avgVisitIntervalDays: number | undefined;
  let nextVisitDue: string | undefined;
  let rebookingOverdue = false;
  if (visits.length >= 2 && first && last) {
    avgVisitIntervalDays = Math.round(daysBetween(first, last) / (visits.length - 1));
    if (avgVisitIntervalDays > 0) {
      nextVisitDue = formatShamsi(new Date(last.getTime() + avgVisitIntervalDays * DAY));
      // Overdue when 20% past the client's own cycle and nothing is booked.
      rebookingOverdue = upcomingBookings === 0 && daysSinceLastVisit! > avgVisitIntervalDays * 1.2;
    }
  }

  const r = scoreRecency(daysSinceLastVisit);
  const f = scoreFrequency(recent.length);
  const m = scoreMonetary(spendLast365);
  const decided = visits.length + cancellations;

  return {
    clientId,
    totalVisits: visits.length,
    visitsLast365: recent.length,
    lifetimeSpend,
    spendLast365,
    firstVisit: first ? formatShamsi(first) : undefined,
    lastVisit: last ? formatShamsi(last) : undefined,
    daysSinceLastVisit,
    avgVisitIntervalDays,
    nextVisitDue,
    rebookingOverdue,
    upcomingBookings,
    openRequests,
    cancellations,
    cancellationRate: decided > 0 ? cancellations / decided : 0,
    favoriteService: mostCommon(visits.map(v => v.r.serviceType)),
    favoriteArtistId: mostCommon(visits.map(v => v.r.targetId)),
    r,
    f,
    m,
    segment: classify(r, f, visits.length),
    pointsEarned: Math.floor(lifetimeSpend * POINTS_PER_TOMAN),
  };
}

/** "MM/DD" of a Shamsi birthday string ("YYYY/MM/DD" or "MM/DD"). */
function birthdayMonthDay(birthday: string): [number, number] | null {
  const parts = toEnglishDigits(birthday).trim().split(/[/-]/).map(n => parseInt(n, 10));
  const [m, d] = parts.length === 3 ? parts.slice(1) : parts;
  if (!Number.isFinite(m) || !Number.isFinite(d) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  return [m, d];
}

/** Days until the next occurrence of a Shamsi birthday (0 = today), or null. */
export function daysUntilBirthday(birthday: string | null | undefined, today: Date = todayUtc()): number | null {
  if (!birthday) return null;
  const md = birthdayMonthDay(birthday);
  if (!md) return null;
  const [jy] = gregorianToJalali(today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate());
  for (const year of [jy, jy + 1]) {
    const d = parseShamsi(`${year}/${md[0]}/${md[1]}`);
    if (d && d.getTime() >= today.getTime()) return daysBetween(today, d);
  }
  return null;
}

export function renderTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}
