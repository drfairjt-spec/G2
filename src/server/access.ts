import { db } from './db';
import type { Actor } from './auth';
import { safeJson } from './mappers';

/**
 * Who may see and change what: profile fields, bookings, hiring offers,
 * discounted slots and leave requests.
 *
 * GET /api/users used to return every field of every account to anyone,
 * including anonymous visitors: phone numbers, e-mail, staff contracts
 * (salary amounts, guarantee documents) and uploaded certificate files.
 * GET /api/client-requests returned every booking with the client's phone.
 */

/** Fields anyone may see. Everything else (including unknown keys) is private. */
const PUBLIC_USER_FIELDS = new Set([
  'id', 'name', 'role', 'avatar', 'coverImage', 'title', 'city', 'bio',
  'yearsOfExperience', 'certifications', 'skills', 'portfolio', 'reviews', 'rating',
  'resumeText', 'isVerified', 'acceptingRequests', 'openForHiring',
  'salonName', 'salonLocation', 'salonDescription', 'jobDescription', 'jobOpenings',
  'managerId', 'workingHoursSchedule', 'socialLinks', 'contactAllowed',
  'assignedServiceIds', 'isVip', 'isLoyalClient', 'loyalToStaffIds',
]);

type UserLike = Record<string, any> & { id: string; role?: string; managerId?: string };

/** The account itself and its own salon manager see the whole profile. */
export function canSeeFullProfile(user: UserLike, viewer: Actor | null): boolean {
  if (!viewer) return false;
  if (viewer.id === user.id) return true;
  return viewer.role === 'manager' && user.managerId === viewer.id;
}

/**
 * A salon manager's phone is the salon's public contact number unless they
 * turned contact off. Artists' and clients' phones are never public.
 */
function isPublicPhone(user: UserLike): boolean {
  return user.role === 'manager' && user.contactAllowed !== false;
}

export function viewUser<T extends UserLike>(user: T, viewer: Actor | null): Partial<T> {
  if (canSeeFullProfile(user, viewer)) return user;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(user)) {
    if (PUBLIC_USER_FIELDS.has(k)) out[k] = v;
  }
  if (isPublicPhone(user)) out.phone = user.phone;
  return out as Partial<T>;
}

// ---------------------------------------------------------------------------
// Profile edits (PUT /api/users/:id)
// ---------------------------------------------------------------------------

/**
 * Fields no one may set through a profile edit. VIP is set only by a verified
 * Zarinpal payment (src/server/payments.ts), and ratings/reviews come from clients, not the profile owner.
 */
const SYSTEM_FIELDS = new Set(['id', 'phone', 'role', 'isVip', 'vipUntil', 'rating', 'reviews']);

/**
 * Fields only the salon manager sets, never the account itself. managerId is
 * listed so the account cannot set it, but no profile edit changes it at all:
 * joining and leaving a salon go through the staff endpoints (src/server/staff.ts).
 */
const MANAGER_FIELDS = new Set(['managerId', 'contract', 'isVerified', 'isLoyalClient', 'loyalToStaffIds']);

/** Staff fields that follow their salon membership, never edited by the person. */
const SALON_DERIVED_FIELDS = new Set(['salonName', 'assignedServiceIds']);

/** What a manager may change on their own staff. */
const STAFF_FIELDS_FOR_MANAGER = ['contract', 'isVerified', 'uploadedCertificates', 'assignedServiceIds', 'workingHoursSchedule'];
/** What a manager may change on a client (loyalty marks). */
const CLIENT_FIELDS_FOR_MANAGER = ['isLoyalClient', 'loyalToStaffIds'];

/** An error with an HTTP status; the central error handler in server.ts sends it as JSON. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Copies `keys` from incoming onto out; a key missing from incoming is cleared (JSON drops undefined). */
function take(out: UserLike, incoming: UserLike, keys: Iterable<string>) {
  for (const k of keys) {
    if (incoming[k] === undefined || incoming[k] === null) delete out[k];
    else out[k] = incoming[k];
  }
}

/**
 * Builds the profile to store from the stored one plus only the fields this
 * editor may change. Before, PUT /api/users/:id saved the whole payload, so a
 * user could set their own managerId (joining any salon's ledger), isVip,
 * isVerified, rating or contract, and a manager could take over any artist
 * by writing their own id into that artist's managerId.
 *
 * managerId is never taken from a profile edit: a full-profile PUT from a
 * browser tab with stale state would otherwise silently drop someone from
 * their salon (or re-add them after termination).
 */
export function applyProfileEdit(stored: UserLike, incoming: UserLike, actor: Actor): UserLike {
  const out: UserLike = { ...stored };

  if (actor.id === stored.id) {
    const keys = new Set([...Object.keys(stored), ...Object.keys(incoming)]);
    // For staff, the salon name and assigned services follow the salon they
    // work in (set by the staff endpoints), so a stale tab cannot restore them.
    const followsSalon = stored.role === 'artist' || stored.role === 'service-staff' ? SALON_DERIVED_FIELDS : new Set<string>();
    take(out, incoming, [...keys].filter(k => !SYSTEM_FIELDS.has(k) && !MANAGER_FIELDS.has(k) && !followsSalon.has(k) && k !== 'uploadedCertificates'));
    // Certificates may be added or removed, but approval is the manager's call.
    if (Array.isArray(incoming.uploadedCertificates)) {
      const before = new Map<string, any>((stored.uploadedCertificates || []).map((c: any) => [c.id, c]));
      out.uploadedCertificates = incoming.uploadedCertificates.map((c: any) => ({
        ...c,
        status: before.get(c.id)?.status ?? 'pending',
      }));
    }
    return out;
  }

  if (actor.role !== 'manager') throw new HttpError(403, 'اجازه ویرایش این کاربر را ندارید');

  let fields: string[];
  if (stored.managerId === actor.id) fields = STAFF_FIELDS_FOR_MANAGER;
  else if (stored.role === 'client') fields = CLIENT_FIELDS_FOR_MANAGER;
  else throw new HttpError(403, 'اجازه ویرایش این کاربر را ندارید');

  take(out, incoming, fields);
  return out;
}

/**
 * The bookings an actor may read: their own (as client or
 * target), and, for a manager, those addressed to their salon or its staff.
 */
export function visibleClientRequests(actor: Actor): any[] {
  if (actor.role === 'manager') {
    const ids = [actor.id, ...staffIdsOf(actor.id)];
    const marks = ids.map(() => '?').join(',');
    return db
      .prepare(`SELECT * FROM client_requests WHERE client_id = ? OR target_id IN (${marks})`)
      .all(actor.id, ...ids) as any[];
  }
  return db
    .prepare('SELECT * FROM client_requests WHERE client_id = ? OR target_id = ?')
    .all(actor.id, actor.id) as any[];
}

/**
 * Taken time slots, without who booked them, so the booking form can still
 * block times that other clients already hold.
 */
export function bookedSlots(): { targetId: string; preferredDate: string; preferredTime: string }[] {
  return (db
    .prepare(`SELECT target_id, preferred_date, preferred_time FROM client_requests
              WHERE status IN ('pending', 'accepted') AND preferred_date IS NOT NULL AND preferred_time IS NOT NULL`)
    .all() as any[]).map(r => ({ targetId: r.target_id, preferredDate: r.preferred_date, preferredTime: r.preferred_time }));
}

// ---------------------------------------------------------------------------
// Relationships and status rules
// ---------------------------------------------------------------------------

// Staff membership has exactly one definition: the user's managerId equals the
// salon manager's id. Finance, CRM, bookings and the staff screen all use it.

/** True when `managerId` manages the salon that `userId` works in. */
export function isManagerOf(managerId: string, userId: string): boolean {
  const row = db.prepare("SELECT role, profile_json FROM users WHERE id = ?").get(userId) as any;
  return Boolean(row) && safeJson<any>(row.profile_json, {}).managerId === managerId;
}

/** Ids of everyone who works in `managerId`'s salon. */
export function staffIdsOf(managerId: string): string[] {
  return (db.prepare('SELECT id, profile_json FROM users').all() as any[])
    .filter(u => u.id !== managerId && safeJson<any>(u.profile_json, {}).managerId === managerId)
    .map(u => u.id as string);
}

/**
 * The side an actor is on in a booking. The provider is the booked artist or
 * salon, or the manager of the booked artist's salon.
 */
export function bookingSide(actor: Actor, clientId: string, targetId: string): 'client' | 'provider' {
  if (actor.id === targetId) return 'provider';
  if (actor.role === 'manager' && isManagerOf(actor.id, targetId)) return 'provider';
  if (actor.id === clientId) return 'client';
  throw new HttpError(403, 'اجازه دسترسی به این نوبت را ندارید');
}

/**
 * Allowed booking status changes per side. A client can only cancel; before,
 * a client could mark their own booking accepted (and change its price).
 */
const BOOKING_TRANSITIONS: Record<'client' | 'provider', Record<string, string[]>> = {
  client: { pending: ['cancelled'], accepted: ['cancelled'] },
  provider: { pending: ['accepted', 'declined', 'cancelled'], accepted: ['cancelled'] },
};

export function assertBookingTransition(side: 'client' | 'provider', from: string, to: string) {
  if (from === to) return;
  if (!BOOKING_TRANSITIONS[side][from]?.includes(to)) {
    throw new HttpError(403, `تغییر وضعیت نوبت از «${from}» به «${to}» مجاز نیست`);
  }
}
