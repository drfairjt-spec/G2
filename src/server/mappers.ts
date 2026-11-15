import { db } from './db';

/**
 * Row <-> API object mappers.
 *
 * The `users` table only has columns for a subset of the frontend `User` shape.
 * Every other field (managerId, isVip, isLoyalClient, jobOpenings, rating, ...)
 * used to be silently dropped by GET /api/users, and because App.tsx replaces
 * its state with the API response on load, those fields were lost on every
 * page refresh. They are now kept in `profile_json` and merged back on read.
 */

const USER_COLUMN_FIELDS = new Set([
  'id', 'name', 'role', 'phone', 'avatar', 'coverImage', 'title', 'city', 'bio',
  'resumeText', 'skills', 'certifications', 'portfolio', 'reviews',
  'openForHiring', 'acceptingRequests', 'salonName', 'salonLocation',
  'salonDescription', 'contract',
]);

const DEFAULT_AVATAR = 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?q=80&w=150&auto=format&fit=crop';

export function safeJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || raw === '') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function groupBy<T extends Record<string, any>>(rows: T[], key: string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = r[key];
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(r);
  }
  return map;
}

function mapPortfolio(p: any) {
  return { id: p.id, imageUrl: p.image_url, url: p.image_url, title: p.title, description: p.description };
}

function mapReview(r: any) {
  return {
    id: r.id,
    reviewerName: r.reviewer_name,
    reviewerAvatar: r.reviewer_avatar,
    rating: r.rating,
    comment: r.comment,
    date: r.created_at,
  };
}

function mapUserRow(u: any, portfolioRows: any[], reviewRows: any[]) {
  const extra = safeJson<Record<string, unknown>>(u.profile_json, {});
  return {
    ...extra,
    id: u.id,
    name: u.name,
    role: u.role,
    phone: u.phone,
    avatar: u.avatar,
    coverImage: u.cover_image,
    title: u.title,
    city: u.city,
    bio: u.bio,
    resumeText: u.resume_text,
    skills: safeJson(u.skills_json, []),
    certifications: safeJson(u.certifications_json, []),
    portfolio: portfolioRows.map(mapPortfolio),
    reviews: reviewRows.map(mapReview),
    openForHiring: Boolean(u.open_for_hiring),
    acceptingRequests: Boolean(u.accepting_requests),
    salonName: u.salon_name,
    salonLocation: u.salon_location,
    salonDescription: u.salon_description,
    contract: u.contract_type
      ? {
          contractType: u.contract_type,
          type: u.contract_type,
          startDate: u.contract_start_date,
          endDate: u.contract_end_date,
          amount: u.contract_amount,
          contractFileUrl: u.contract_file_url,
          guaranteeType: u.guarantee_type,
          guaranteeFileUrl: u.guarantee_file_url,
        }
      : undefined,
    // A paid VIP month ends at vipUntil (set by src/server/payments.ts).
    ...(typeof extra.vipUntil === 'number' && extra.vipUntil < Date.now() ? { isVip: false } : {}) as Record<string, unknown>,
  };
}

/** Loads all users with 3 queries total (previously 1 + 2N queries). */
export function loadAllUsers() {
  const users = db.prepare('SELECT * FROM users').all() as any[];
  const portfolio = groupBy(db.prepare('SELECT * FROM portfolio_items').all() as any[], 'user_id');
  const reviews = groupBy(db.prepare('SELECT * FROM reviews').all() as any[], 'user_id');
  return users.map(u => mapUserRow(u, portfolio.get(u.id) || [], reviews.get(u.id) || []));
}

export function loadUser(id: string) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
  if (!u) return null;
  const portfolio = db.prepare('SELECT * FROM portfolio_items WHERE user_id = ?').all(id) as any[];
  const reviews = db.prepare('SELECT * FROM reviews WHERE user_id = ?').all(id) as any[];
  return mapUserRow(u, portfolio, reviews);
}

const upsertUserStmt = () => db.prepare(`
  INSERT INTO users (
    id, name, role, phone, avatar, cover_image, title, city, bio, resume_text,
    skills_json, certifications_json, open_for_hiring, accepting_requests,
    salon_name, salon_location, salon_description, contract_type,
    contract_start_date, contract_end_date, contract_amount, contract_file_url,
    guarantee_type, guarantee_file_url, profile_json
  ) VALUES (
    @id, @name, @role, @phone, @avatar, @cover_image, @title, @city, @bio, @resume_text,
    @skills_json, @certifications_json, @open_for_hiring, @accepting_requests,
    @salon_name, @salon_location, @salon_description, @contract_type,
    @contract_start_date, @contract_end_date, @contract_amount, @contract_file_url,
    @guarantee_type, @guarantee_file_url, @profile_json
  )
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name, role = excluded.role, phone = excluded.phone,
    avatar = excluded.avatar, cover_image = excluded.cover_image, title = excluded.title,
    city = excluded.city, bio = excluded.bio, resume_text = excluded.resume_text,
    skills_json = excluded.skills_json, certifications_json = excluded.certifications_json,
    open_for_hiring = excluded.open_for_hiring, accepting_requests = excluded.accepting_requests,
    salon_name = excluded.salon_name, salon_location = excluded.salon_location,
    salon_description = excluded.salon_description, contract_type = excluded.contract_type,
    contract_start_date = excluded.contract_start_date, contract_end_date = excluded.contract_end_date,
    contract_amount = excluded.contract_amount, contract_file_url = excluded.contract_file_url,
    guarantee_type = excluded.guarantee_type, guarantee_file_url = excluded.guarantee_file_url,
    profile_json = excluded.profile_json
`);

/** Child-row ids are global PKs, so namespace them by owner (idempotently). */
const scopedId = (ownerId: string, id: string) =>
  String(id).startsWith(`${ownerId}:`) ? String(id) : `${ownerId}:${id}`;

const nz = (v: unknown) => (v === undefined || v === '' ? null : v);

/** Upserts a frontend-shaped User. Portfolio/reviews are replaced as a set. */
export function saveUser(user: any) {
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(user)) {
    if (!USER_COLUMN_FIELDS.has(k) && v !== undefined) extra[k] = v;
  }
  const c = user.contract || {};
  const tx = db.transaction(() => {
    upsertUserStmt().run({
      id: user.id,
      name: user.name,
      role: user.role,
      phone: user.phone,
      avatar: nz(user.avatar) ?? DEFAULT_AVATAR,
      cover_image: nz(user.coverImage),
      title: nz(user.title),
      city: nz(user.city),
      bio: nz(user.bio),
      resume_text: nz(user.resumeText),
      skills_json: JSON.stringify(user.skills || []),
      certifications_json: JSON.stringify(user.certifications || []),
      open_for_hiring: user.openForHiring ? 1 : 0,
      accepting_requests: user.acceptingRequests === false ? 0 : 1,
      salon_name: nz(user.salonName),
      salon_location: nz(user.salonLocation),
      salon_description: nz(user.salonDescription),
      contract_type: nz(c.contractType ?? c.type),
      contract_start_date: nz(c.startDate),
      contract_end_date: nz(c.endDate),
      contract_amount: nz(c.amount),
      contract_file_url: nz(c.contractFileUrl),
      guarantee_type: nz(c.guaranteeType),
      guarantee_file_url: nz(c.guaranteeFileUrl),
      profile_json: JSON.stringify(extra),
    });

    if (Array.isArray(user.portfolio)) {
      db.prepare('DELETE FROM portfolio_items WHERE user_id = ?').run(user.id);
      const ins = db.prepare('INSERT INTO portfolio_items (id, user_id, image_url, title, description) VALUES (?, ?, ?, ?, ?)');
      for (const p of user.portfolio) {
        const url = p.imageUrl || p.url;
        if (!url) continue;
        ins.run(scopedId(user.id, p.id), user.id, url, nz(p.title), nz(p.description));
      }
    }
    if (Array.isArray(user.reviews)) {
      // Reviews clients posted for a booking (booking_id set) belong to the
      // client, not to whoever saves this profile: keep them as they are.
      db.prepare('DELETE FROM reviews WHERE user_id = ? AND booking_id IS NULL').run(user.id);
      const ins = db.prepare('INSERT OR IGNORE INTO reviews (id, user_id, reviewer_name, reviewer_avatar, rating, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
      for (const r of user.reviews) {
        const rating = Math.min(5, Math.max(1, Math.round(Number(r.rating) || 5)));
        ins.run(scopedId(user.id, r.id), user.id, r.reviewerName || 'کاربر', nz(r.reviewerAvatar), rating, nz(r.comment), nz(r.date));
      }
    }
  });
  tx();
}

export function mapClientRequestRow(r: any, users: Map<string, any>) {
  const client = users.get(r.client_id);
  const target = users.get(r.target_id);
  const extra = safeJson<Record<string, unknown>>(r.extra_json, {});
  return {
    ...extra,
    id: r.id,
    clientId: r.client_id,
    clientName: client?.name ?? extra.clientName ?? 'کاربر لجندین',
    clientPhone: client?.phone ?? extra.clientPhone ?? '',
    targetId: r.target_id,
    targetName: extra.targetName ?? (target?.salon_name || target?.name) ?? 'متخصص زیبایی',
    targetType: r.target_type,
    serviceType: r.service_type,
    serviceId: r.service_id ?? undefined,
    preferredDate: r.preferred_date,
    preferredTime: r.preferred_time,
    note: r.note ?? '',
    status: r.status,
    price: r.price ?? undefined,
    // cancellation is an object (CancellationDetails); legacy rows stored '[]'
    cancellation: (() => {
      const c = safeJson<any>(r.cancellation_json, null);
      return c && !Array.isArray(c) ? c : undefined;
    })(),
    createdAt: r.created_at,
  };
}

export function mapTransactionRow(t: any) {
  return {
    id: t.id,
    salonId: t.salon_id,
    direction: t.direction,
    category: t.category,
    amount: t.amount,
    date: t.date,
    description: t.description ?? undefined,
    receiptUrl: t.receipt_url ?? undefined,
    relatedStaffId: t.related_staff_id ?? undefined,
    relatedRequestId: t.related_request_id ?? undefined,
    createdAt: t.created_at,
  };
}
