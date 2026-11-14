import express from 'express';
import { randomUUID } from 'crypto';
import { db } from './db';
import { Actor, normalizePhone, requireActor, resolveActor } from './auth';
import { loadUser, saveUser, safeJson } from './mappers';
import { HttpError, viewUser } from './access';
import { getCurrentJalaliDateString } from '../utils/shamsi';

/**
 * Salon staff: who works where, and the only ways that changes.
 *
 * Membership is the user's `managerId` (see staffIdsOf in access.ts). Profile
 * edits never change it; these do:
 *   - a manager adds a new staff account          POST /api/staff
 *   - an artist accepts a hiring offer            PUT  /api/hiring-offers/:id (server.ts)
 *   - a manager accepts a job application         POST /api/job-applications/:id/accept
 *   - a manager ends a contract, or staff leave   POST /api/staff/:id/terminate
 *
 * Before, each of these only changed the browser's copy: added staff vanished
 * on reload, accepting an offer never linked the artist, and ex-staff kept
 * their managerId (and so their ledger access) after termination.
 */

export const STAFF_ROLES = ['artist', 'service-staff'];
const CONTRACT_TYPES = ['درصدی', 'اجاره‌ای', 'حقوق ثابت'];
const GUARANTEE_TYPES = ['سفته', 'چک'];

const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

/** Only links to files we serve (or https links); blob: and data: URLs mean nothing to anyone else. */
const fileUrl = (v: unknown): string | undefined => {
  const s = str(v, 500);
  return s && (s.startsWith('/uploads/') || s.startsWith('https://')) ? s : undefined;
};

/** Validates a contract sent by a manager. */
export function parseContract(input: any): Record<string, string> {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'اطلاعات قرارداد ارسال نشده است');
  const contractType = input.contractType ?? input.type;
  if (!CONTRACT_TYPES.includes(contractType)) throw new HttpError(400, 'نوع قرارداد نامعتبر است');
  const amount = str(input.amount, 200);
  if (!amount) throw new HttpError(400, 'مبلغ یا شرایط مالی قرارداد را وارد کنید');
  const out: Record<string, string> = {
    contractType,
    startDate: str(input.startDate, 20) || getCurrentJalaliDateString(),
    amount,
  };
  const endDate = str(input.endDate, 20);
  if (endDate) out.endDate = endDate;
  if (GUARANTEE_TYPES.includes(input.guaranteeType)) out.guaranteeType = input.guaranteeType;
  const contractFileUrl = fileUrl(input.contractFileUrl);
  if (contractFileUrl) out.contractFileUrl = contractFileUrl;
  const guaranteeFileUrl = fileUrl(input.guaranteeFileUrl);
  if (guaranteeFileUrl) out.guaranteeFileUrl = guaranteeFileUrl;
  return out;
}

/**
 * A hiring offer carries its terms as free text ("۳۵,۰۰۰,۰۰۰ تومان حقوق ثابت
 * + ۴۰٪ پورسانت"); the contract type is read from it, commission by default.
 */
export function contractFromOffer(offerAmount: string | null | undefined): Record<string, string> {
  const amount = str(offerAmount, 200) || 'طبق توافق';
  const contractType = amount.includes('اجاره') ? 'اجاره‌ای' : amount.includes('ثابت') ? 'حقوق ثابت' : 'درصدی';
  return { contractType, startDate: getCurrentJalaliDateString(), amount };
}

function requireManager(actor: Actor) {
  if (actor.role !== 'manager') throw new HttpError(403, 'این کار فقط از مدیر سالن ساخته است');
}

/**
 * Links a user to a salon with a contract. Someone already working at another
 * salon must end that contract first; re-linking to the same salon just
 * replaces the contract. Call inside a transaction with the status change
 * (offer or application) that justifies it.
 */
export function linkToSalon(
  userId: string,
  managerId: string,
  contract: Record<string, string>,
  opts: { keepContractIfSameSalon?: boolean } = {},
) {
  const user = loadUser(userId) as any;
  if (!user) throw new HttpError(404, 'کاربر پیدا نشد');
  if (!STAFF_ROLES.includes(user.role)) throw new HttpError(400, 'فقط آرتیست یا پرسنل خدماتی می‌تواند عضو سالن شود');
  if (user.managerId && user.managerId !== managerId) {
    throw new HttpError(409, 'این همکار در حال حاضر عضو سالن دیگری است و ابتدا باید آن همکاری پایان یابد');
  }
  const manager = loadUser(managerId) as any;
  if (manager?.role !== 'manager') throw new HttpError(400, 'سالن مقصد نامعتبر است');
  // An offer's free-text terms must not overwrite the contract the manager
  // already set up (guarantee, files) for someone who works there.
  const keep = opts.keepContractIfSameSalon && user.managerId === managerId && user.contract;
  saveUser({ ...user, managerId, contract: keep ? user.contract : contract, salonName: manager.salonName || manager.name, openForHiring: false });
}

/** Ends someone's membership: no salon, no contract, back on the job market. */
export function unlinkFromSalon(userId: string) {
  const user = loadUser(userId) as any;
  if (!user) throw new HttpError(404, 'کاربر پیدا نشد');
  const { managerId, contract, salonName, assignedServiceIds, ...rest } = user;
  saveUser({ ...rest, openForHiring: true });
}

function mapJobApplication(row: any, names: Map<string, string>) {
  const extra = safeJson<Record<string, unknown>>(row.extra_json, {});
  return {
    ...extra,
    id: row.id,
    applicantId: row.applicant_id,
    applicantName: names.get(row.applicant_id) ?? 'متقاضی',
    salonId: row.salon_id,
    message: row.message ?? '',
    status: row.status,
    createdAt: row.created_at,
  };
}

export const staffRouter = express.Router();

/** A manager registers a new staff member. That person later signs in with this phone by OTP. */
staffRouter.post('/api/staff', requireActor, (req, res) => {
  const actor = req.actor!;
  requireManager(actor);
  const b = req.body || {};
  const name = str(b.name, 200);
  if (!name) throw new HttpError(400, 'نام همکار را وارد کنید');
  const phone = normalizePhone(b.phone);
  if (!phone) throw new HttpError(400, 'شماره موبایل معتبر نیست (مثال: ۰۹۱۲۱۲۳۴۵۶۷)');
  if (!STAFF_ROLES.includes(b.role)) throw new HttpError(400, 'نقش همکار نامعتبر است');
  if (db.prepare('SELECT 1 FROM users WHERE phone = ?').get(phone)) {
    throw new HttpError(409, 'این شماره قبلاً در لجندین ثبت شده است؛ از بخش استخدام برای او پیشنهاد همکاری بفرستید');
  }
  const contract = parseContract(b.contract);
  const manager = loadUser(actor.id) as any;
  const years = Number(b.yearsOfExperience);
  const serviceIds = Array.isArray(b.assignedServiceIds)
    ? [...new Set(b.assignedServiceIds.filter((x: unknown) => typeof x === 'string'))]
    : [];
  const known = new Set((db.prepare('SELECT id FROM services').all() as any[]).map(r => r.id));

  const user = {
    id: randomUUID(),
    name,
    phone,
    role: b.role,
    email: str(b.email, 200),
    avatar: fileUrl(b.avatar),
    title: str(b.title, 100),
    bio: str(b.bio, 2000),
    city: manager?.city,
    yearsOfExperience: Number.isFinite(years) && years >= 0 && years <= 80 ? Math.round(years) : undefined,
    skills: [],
    certifications: [],
    openForHiring: false,
    acceptingRequests: true,
    assignedServiceIds: serviceIds.filter(id => known.has(id as string)),
    managerId: actor.id,
    salonName: manager?.salonName || manager?.name,
    contract,
  };
  saveUser(user);
  res.status(201).json({ user: viewUser(loadUser(user.id)!, actor) });
});

/** Ends a contract: the salon's manager, or the staff member themselves (leaving). */
staffRouter.post('/api/staff/:id/terminate', requireActor, (req, res) => {
  const actor = req.actor!;
  const stored = loadUser(req.params.id) as any;
  if (!stored) throw new HttpError(404, 'کاربر پیدا نشد');
  const isOwnManager = actor.role === 'manager' && stored.managerId === actor.id;
  const isSelf = actor.id === stored.id;
  if (!isOwnManager && !isSelf) throw new HttpError(403, 'فقط مدیر همان سالن می‌تواند این همکاری را پایان دهد');
  if (!stored.managerId) throw new HttpError(409, 'این کاربر عضو هیچ سالنی نیست');
  unlinkFromSalon(stored.id);
  res.json({ user: viewUser(loadUser(stored.id)!, actor) });
});

// ---------------------------------------------------------------------------
// Job applications (an artist asks to join a salon)
// ---------------------------------------------------------------------------

function namesById(): Map<string, string> {
  return new Map((db.prepare('SELECT id, name FROM users').all() as any[]).map(r => [r.id, r.name]));
}

/** The applicant sees their own applications; a manager sees those sent to their salon. */
staffRouter.get('/api/job-applications', (req, res) => {
  const actor = resolveActor(req);
  if (!actor) return res.json([]);
  const rows = db
    .prepare('SELECT * FROM job_applications WHERE applicant_id = ? OR salon_id = ? ORDER BY created_at DESC')
    .all(actor.id, actor.id) as any[];
  const names = namesById();
  res.json(rows.map(r => mapJobApplication(r, names)));
});

staffRouter.post('/api/job-applications', requireActor, (req, res) => {
  const actor = req.actor!;
  if (!STAFF_ROLES.includes(actor.role)) throw new HttpError(403, 'درخواست همکاری فقط توسط آرتیست یا پرسنل خدماتی ارسال می‌شود');
  const b = req.body || {};
  const salon = db.prepare('SELECT role FROM users WHERE id = ?').get(b.salonId) as any;
  if (salon?.role !== 'manager') throw new HttpError(400, 'سالن مقصد نامعتبر است');
  if (actor.managerId === b.salonId) throw new HttpError(409, 'شما همین حالا عضو این سالن هستید');
  if (db.prepare("SELECT 1 FROM job_applications WHERE applicant_id = ? AND salon_id = ? AND status = 'pending'").get(actor.id, b.salonId)) {
    throw new HttpError(409, 'درخواست قبلی شما برای این سالن هنوز در انتظار بررسی است');
  }
  const message = str(b.message, 2000);
  if (!message) throw new HttpError(400, 'متن درخواست همکاری را بنویسید');
  const extra: Record<string, string> = {};
  for (const [k, max] of [['positionTitle', 200], ['applicantPhone', 20], ['resumeSummary', 4000], ['resumeFileName', 200], ['resumeFileSize', 20]] as const) {
    const v = str(b[k], max);
    if (v) extra[k] = v;
  }
  const resumeFileUrl = fileUrl(b.resumeFileUrl);
  if (resumeFileUrl) extra.resumeFileUrl = resumeFileUrl;
  const id = randomUUID();
  db.prepare(`INSERT INTO job_applications (id, applicant_id, salon_id, message, status, extra_json, created_at)
              VALUES (?, ?, ?, ?, 'pending', ?, ?)`)
    .run(id, actor.id, b.salonId, message, JSON.stringify(extra), getCurrentJalaliDateString());
  const row = db.prepare('SELECT * FROM job_applications WHERE id = ?').get(id);
  res.status(201).json(mapJobApplication(row, namesById()));
});

/** Loads a pending application addressed to this manager's salon. */
function pendingApplicationFor(actor: Actor, id: string): any {
  requireManager(actor);
  const app = db.prepare('SELECT * FROM job_applications WHERE id = ?').get(id) as any;
  if (!app || app.salon_id !== actor.id) throw new HttpError(404, 'درخواست همکاری پیدا نشد');
  if (app.status !== 'pending') throw new HttpError(409, 'به این درخواست قبلاً پاسخ داده شده است');
  return app;
}

/** Hire: accept the application and link the applicant to the salon with a contract, atomically. */
staffRouter.post('/api/job-applications/:id/accept', requireActor, (req, res) => {
  const actor = req.actor!;
  const contract = parseContract(req.body?.contract);
  db.transaction(() => {
    const app = pendingApplicationFor(actor, req.params.id);
    linkToSalon(app.applicant_id, actor.id, contract);
    db.prepare("UPDATE job_applications SET status = 'accepted' WHERE id = ?").run(app.id);
  })();
  const app = db.prepare('SELECT * FROM job_applications WHERE id = ?').get(req.params.id) as any;
  res.json({ application: mapJobApplication(app, namesById()), user: viewUser(loadUser(app.applicant_id)!, actor) });
});

staffRouter.post('/api/job-applications/:id/decline', requireActor, (req, res) => {
  const app = pendingApplicationFor(req.actor!, req.params.id);
  db.prepare("UPDATE job_applications SET status = 'declined' WHERE id = ?").run(app.id);
  res.json({ application: mapJobApplication({ ...app, status: 'declined' }, namesById()) });
});
