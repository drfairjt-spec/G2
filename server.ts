import './src/server/env'; // must stay first: loads .env before any module reads process.env
import express from "express";
import path from "path";
import { GoogleGenAI } from "@google/genai";
import multer from 'multer';
import { randomUUID } from 'crypto';
import fs from 'fs';
import { db, syncFromPrimary } from './src/server/db';
import { seedDatabase } from './src/server/seed';
import { syncServiceCatalog } from './src/server/serviceCatalogSync';
import { scheduleNightlyBackup } from './src/server/backup';
import { scheduleReminders } from './src/server/reminders';
import { loadAllUsers, loadUser, saveUser, safeJson, mapClientRequestRow, mapTransactionRow } from './src/server/mappers';
import { resolveActor, requireActor, Actor, isOtpDevMode, devOtpCode, isTestLoginEnabled } from './src/server/auth';
import { authRouter } from './src/server/authRoutes';
import { getSmsProvider } from './src/server/sms';
import { crmRouter, getCrmSnapshot } from './src/server/crmRoutes';
import { staffRouter, linkToSalon, contractFromOffer } from './src/server/staff';
import { getCurrentJalaliDateString } from './src/utils/shamsi';
import { messagesRouter } from './src/server/messages';
import { coursesRouter } from './src/server/courses';
import { paymentsRouter } from './src/server/payments';
import { reviewsRouter, reviewedBookingIds } from './src/server/reviews';
import { admitChatRequest, assertAssistantAvailable, assistantStatus, markAssistantDown, markAssistantUp, refundChatRequest, isServiceFailure, ASSISTANT_UNAVAILABLE } from './src/server/assistant';
import { claimedSlotFor, assertBookable, syncBookingIncome, normalizeShamsiDate, isSlotTime, BOOKING_INCOME_PREFIX } from './src/server/bookings';
import {
  HttpError, viewUser, applyProfileEdit, visibleClientRequests, bookedSlots,
  bookingSide, assertBookingTransition, isManagerOf,
} from './src/server/access';

let aiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new HttpError(503, "GEMINI_API_KEY is not configured on the server.");
    }
    aiClient = new GoogleGenAI({
      apiKey,
      // Fail in 25s rather than hang when Gemini is blocked on the network.
      httpOptions: { headers: { "User-Agent": "aistudio-build" }, timeout: 25_000 },
    });
  }
  return aiClient;
}


const app = express();
app.disable('x-powered-by');
const PORT = Number(process.env.PORT) || 3000;
// Behind nginx on the same machine, set HOST=127.0.0.1 so the app port is not
// reachable from outside: a direct caller could otherwise send its own
// X-Forwarded-For (trusted below) and dodge the per-IP OTP limit.
const HOST = process.env.HOST || '0.0.0.0';

// Behind a reverse proxy (Cloud Run, nginx) req.ip must come from
// X-Forwarded-For, otherwise every visitor shares the proxy's IP and the
// per-IP OTP limit would lock everyone out. Set TRUST_PROXY_HOPS=0 when the
// server is exposed directly.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 1));

// Turso (Vercel): pull other instances' writes before handling an API call.
app.use('/api', (_req, _res, next) => {
  try { syncFromPrimary(); next(); } catch (err) { next(err); }
});

// Profiles may still carry base64 images (data URLs), hence the larger limit.
app.use(express.json({ limit: '10mb' }));

// Basic hardening headers (no dependency needed).
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------
const UPLOAD_ROOT = process.env.UPLOAD_ROOT || path.join(process.cwd(), 'uploads');
const UPLOAD_CATEGORIES = ['avatars', 'covers', 'portfolio', 'posts', 'receipts', 'contracts', 'resumes'];
// The extension is derived from the (allow-listed) MIME type, never from the
// client-supplied filename: previously "x.html" sent as image/png was stored
// as .html and served from our origin (stored XSS).
const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};

// On Vercel (shared Turso database) files go into the database too: each
// serverless instance has its own /tmp, so a file written there would be
// missing on the next request. Vercel also caps request bodies at 4.5 MB.
const UPLOADS_IN_DB = Boolean(process.env.TURSO_DATABASE_URL);
if (UPLOADS_IN_DB) {
  db.exec('CREATE TABLE IF NOT EXISTS uploads (name TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL)');
}

const storage = UPLOADS_IN_DB ? multer.memoryStorage() : multer.diskStorage({
  destination: (req: any, _file: any, cb: any) => {
    const category = UPLOAD_CATEGORIES.includes(req.params.category) ? req.params.category : 'misc';
    const dir = path.join(UPLOAD_ROOT, category);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req: any, file: any, cb: any) => {
    cb(null, `${randomUUID()}${MIME_EXT[file.mimetype]}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: (UPLOADS_IN_DB ? 4 : 8) * 1024 * 1024 },
  fileFilter: (_req: any, file: any, cb: any) => cb(null, file.mimetype in MIME_EXT),
});

const UPLOAD_CSP = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'";

app.post('/api/upload/:category', requireActor, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'فایلی ارسال نشده یا نوع آن مجاز نیست' });
  const category = UPLOAD_CATEGORIES.includes(req.params.category) ? req.params.category : 'misc';
  if (UPLOADS_IN_DB) {
    const filename = `${randomUUID()}${MIME_EXT[req.file.mimetype]}`;
    db.prepare('INSERT INTO uploads (name, mime, data, created_at) VALUES (?, ?, ?, ?)')
      .run(`${category}/${filename}`, req.file.mimetype, req.file.buffer, Date.now());
    return res.json({ url: `/uploads/${category}/${filename}` });
  }
  res.json({ url: `/uploads/${category}/${req.file.filename}` });
});

if (UPLOADS_IN_DB) {
  app.get('/uploads/:category/:file', (req, res) => {
    syncFromPrimary();
    const row = db.prepare('SELECT mime, data FROM uploads WHERE name = ?').get(`${req.params.category}/${req.params.file}`) as any;
    if (!row) return res.status(404).end();
    res.setHeader('Content-Type', row.mime);
    res.setHeader('Content-Security-Policy', UPLOAD_CSP);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.end(Buffer.from(row.data));
  });
} else {
  app.use('/uploads', express.static(UPLOAD_ROOT, {
    setHeaders: res => res.setHeader('Content-Security-Policy', UPLOAD_CSP),
  }));
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------
const isNonEmptyString = (v: unknown, max = 5000): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isNonNegativeInt = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
const nz = (v: unknown) => (v === undefined || v === '' ? null : v);

function requireActorOrThrow(req: express.Request): Actor {
  const actor = resolveActor(req);
  if (!actor) throw new HttpError(401, 'ابتدا وارد حساب کاربری شوید');
  return actor;
}

/**
 * The salon whose ledger the caller may change: only a manager writes their
 * own salon's ledger (staff can read their own rows, see GET below). The
 * salon is derived from the caller, never from the payload.
 */
function ledgerSalonOf(actor: Actor): string {
  if (actor.role === 'manager') return actor.id;
  throw new HttpError(403, 'ثبت و ویرایش تراکنش‌های مالی فقط توسط مدیر سالن انجام می‌شود');
}

/** Booking income rows are kept in step with their booking by the server only. */
function assertNotBookingIncome(id: string) {
  if (id.startsWith(BOOKING_INCOME_PREFIX)) {
    throw new HttpError(403, 'درآمد نوبت‌ها خودکار ثبت می‌شود؛ برای تغییر آن، خود نوبت را ویرایش یا لغو کنید');
  }
}

function userIndex(): Map<string, any> {
  const rows = db.prepare('SELECT id, name, phone, salon_name, profile_json FROM users').all() as any[];
  return new Map(rows.map(r => [r.id, r]));
}

// ---------------------------------------------------------------------------
// Auth (phone OTP + session cookie)
// ---------------------------------------------------------------------------
app.use(authRouter);

// Staff membership (add, hire from an application, terminate) and job applications.
app.use(staffRouter);
// Salon-to-salon messages and training courses (were browser-only).
app.use(messagesRouter);
app.use(coursesRouter);
// VIP payments (Zarinpal): VIP is granted only after server-side verification.
app.use(paymentsRouter);
// Client reviews of their own accepted bookings.
app.use(reviewsRouter);

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
// Private fields (phones, e-mail, contracts, documents) only go to the account
// itself and its own salon manager; see src/server/access.ts.
app.get('/api/users', (req, res) => {
  const viewer = resolveActor(req);
  res.json(loadAllUsers().map(u => viewUser(u, viewer)));
});

app.get('/api/users/:id', (req, res) => {
  const user = loadUser(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json(viewUser(user, resolveActor(req)));
});


app.put('/api/users/:id', (req, res) => {
  const user = req.body || {};
  if (user.id !== req.params.id) return res.status(400).json({ error: 'id mismatch' });
  if (!isNonEmptyString(user.name, 200)) return res.status(400).json({ error: 'name is required' });
  const actor = requireActorOrThrow(req);
  const existing = db.prepare('SELECT id, role, phone, profile_json FROM users WHERE id = ?').get(user.id) as any;
  // Accounts are only created by /api/auth/verify-otp (verified phone).
  if (!existing) throw new HttpError(403, 'ثبت‌نام فقط از طریق تأیید شماره موبایل انجام می‌شود');

  // Only the fields this editor may change are taken from the payload; the rest
  // comes from the stored profile (see applyProfileEdit for the rules). The
  // phone is verified by OTP and the role is fixed at registration.
  const toSave = applyProfileEdit(loadUser(user.id)!, user, actor);
  saveUser({ ...toSave, phone: existing.phone, role: existing.role });
  res.json({ id: user.id });
});

// ---------------------------------------------------------------------------
// Transactions (tenant = salon)
// ---------------------------------------------------------------------------
app.get('/api/transactions', (req, res) => {
  const actor = resolveActor(req);
  // Ledgers are private to their salon. Without an identity, return nothing.
  if (!actor) return res.json([]);
  let rows: any[];
  if (actor.role === 'manager') {
    rows = db.prepare('SELECT * FROM transactions WHERE salon_id = ?').all(actor.id) as any[];
  } else if (actor.managerId) {
    rows = db.prepare('SELECT * FROM transactions WHERE salon_id = ? AND related_staff_id = ?').all(actor.managerId, actor.id) as any[];
  } else {
    rows = [];
  }
  res.json(rows.map(mapTransactionRow));
});

function writeTransaction(id: string, body: any, actor: Actor) {
  const { direction, category, amount, date, description, receiptUrl, relatedStaffId, relatedRequestId } = body;
  if (!['income', 'cost'].includes(direction)) throw new HttpError(400, 'direction must be income or cost');
  if (!isNonEmptyString(category, 100)) throw new HttpError(400, 'category is required');
  if (!Number.isInteger(amount) || amount <= 0) throw new HttpError(400, 'amount must be a positive integer (Toman)');
  assertNotBookingIncome(id);
  const salonId = ledgerSalonOf(actor);
  const existing = db.prepare('SELECT salon_id FROM transactions WHERE id = ?').get(id) as any;
  if (existing && existing.salon_id !== salonId) throw new HttpError(404, 'Not found');
  const staffExists = relatedStaffId ? db.prepare('SELECT 1 FROM users WHERE id = ?').get(relatedStaffId) : null;
  const requestExists = relatedRequestId ? db.prepare('SELECT 1 FROM client_requests WHERE id = ?').get(relatedRequestId) : null;
  db.prepare(`
    INSERT INTO transactions (id, salon_id, direction, category, amount, date, description, receipt_url, related_staff_id, related_request_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      direction = excluded.direction, category = excluded.category, amount = excluded.amount,
      date = excluded.date, description = excluded.description, receipt_url = excluded.receipt_url,
      related_staff_id = excluded.related_staff_id, related_request_id = excluded.related_request_id
  `).run(
    id, salonId, direction, category, amount, nz(date), nz(description), nz(receiptUrl),
    staffExists ? relatedStaffId : null, requestExists ? relatedRequestId : null,
  );
}

app.post('/api/transactions', (req, res) => {
  const actor = requireActorOrThrow(req);
  // Accept both the legacy snake_case payload and the frontend camelCase shape.
  const b = req.body || {};
  const id = randomUUID();
  writeTransaction(id, {
    direction: b.direction, category: b.category, amount: b.amount, date: b.date, description: b.description,
    receiptUrl: b.receiptUrl ?? b.receipt_url, relatedStaffId: b.relatedStaffId ?? b.related_staff_id,
    relatedRequestId: b.relatedRequestId ?? b.related_request_id,
  }, actor);
  res.status(201).json({ id });
});

app.put('/api/transactions/:id', (req, res) => {
  writeTransaction(req.params.id, req.body || {}, requireActorOrThrow(req));
  res.json({ id: req.params.id });
});

app.delete('/api/transactions/:id', (req, res) => {
  const actor = requireActorOrThrow(req);
  assertNotBookingIncome(req.params.id);
  db.prepare('DELETE FROM transactions WHERE id = ? AND salon_id = ?').run(req.params.id, ledgerSalonOf(actor));
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Client requests (bookings)
// ---------------------------------------------------------------------------
// Bookings (with the client's phone) only go to the parties: the client, the
// booked artist/salon, and that salon's manager. Anonymous callers get none.
app.get('/api/client-requests', (req, res) => {
  const actor = resolveActor(req);
  if (!actor) return res.json([]);
  const users = userIndex();
  const reviewed = actor.role === 'client' ? reviewedBookingIds(actor.id) : new Set<string>();
  res.json(visibleClientRequests(actor).map(r => ({ ...mapClientRequestRow(r, users), ...(reviewed.has(r.id) ? { reviewed: true } : {}) })));
});

// Taken slots without client details, for the booking form's clash check.
app.get('/api/booked-slots', (_req, res) => {
  res.json(bookedSlots());
});

const REQUEST_STATUSES = ['pending', 'accepted', 'declined', 'cancelled'];

function writeClientRequest(id: string, b: any, actor: Actor) {
  const status = b.status || 'pending';
  if (!REQUEST_STATUSES.includes(status)) throw new HttpError(400, 'invalid status');
  const existing = db.prepare('SELECT * FROM client_requests WHERE id = ?').get(id) as any;
  if (existing) return updateClientRequest(existing, b, status, actor);

  const clientId = b.clientId ?? b.client_id;
  const targetId = b.targetId ?? b.target_id;
  const targetType = b.targetType ?? b.target_type;
  const serviceType = b.serviceType ?? b.service_type;
  if (!isNonEmptyString(clientId) || !isNonEmptyString(targetId) || !['artist', 'salon'].includes(targetType) || !isNonEmptyString(serviceType, 300)) {
    throw new HttpError(400, 'clientId, targetId, targetType and serviceType are required');
  }
  if (actor.id !== clientId) throw new HttpError(403, 'نوبت فقط توسط خود مشتری ثبت می‌شود');
  if (status !== 'pending') throw new HttpError(400, 'نوبت جدید باید در وضعیت «در انتظار» ثبت شود');
  assertBookable(targetId, targetType, clientId, b);
  const date = normalizeShamsiDate(b.preferredDate ?? b.preferred_date);
  const time = b.preferredTime ?? b.preferred_time;

  const serviceId = b.serviceId ?? b.service_id;
  const service = serviceId ? db.prepare('SELECT id, price FROM services WHERE id = ?').get(serviceId) as any : null;
  // A new booking's price is never the client's to choose: it is the claimed
  // discounted slot's price, else the chosen service's list price, else open
  // (the provider sets it when accepting). Before, a client could book at any price.
  const slot = claimedSlotFor(clientId, targetId, date, time);
  const price = slot ? slot.discounted_price : service?.price || null;
  db.prepare(`
    INSERT INTO client_requests
      (id, client_id, target_id, target_type, service_type, service_id, preferred_date, preferred_time, note, status, price, cancellation_json, extra_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL, ?, COALESCE(?, datetime('now')))
  `).run(
    id, clientId, targetId, targetType, service ? serviceType : serviceType.trim().slice(0, 300), service ? serviceId : null,
    date, time, nz(typeof b.note === 'string' ? b.note.slice(0, 2000) : null), price,
    JSON.stringify({ clientName: b.clientName, clientPhone: b.clientPhone, targetName: b.targetName }),
    nz(b.createdAt),
  );
}

/**
 * Changes to an existing booking. The service, date and time never change
 * (there is no rescheduling; a moved booking would skip the slot and price
 * checks), so a stale full-object PUT cannot revert anything either. The
 * client may edit the note while pending and cancel; the provider changes the
 * status and may set the price (needed for custom services).
 */
function updateClientRequest(existing: any, b: any, status: string, actor: Actor) {
  const side = bookingSide(actor, existing.client_id, existing.target_id);
  assertBookingTransition(side, existing.status, status);

  let price = existing.price;
  if (side === 'provider' && b.price !== undefined && b.price !== null && b.price !== existing.price) {
    if (!isNonNegativeInt(b.price) || b.price > 1_000_000_000) throw new HttpError(400, 'مبلغ نوبت باید عدد صحیح و نامنفی (تومان) باشد');
    price = b.price;
  }
  const note = side === 'client' && existing.status === 'pending' && typeof b.note === 'string' ? b.note.slice(0, 2000) : existing.note;
  // Cancellation details are recorded once, by whoever cancels.
  const cancellation = status === 'cancelled' && existing.status !== 'cancelled'
    ? (b.cancellation ?? null)
    : safeJson(existing.cancellation_json, null);
  db.prepare(`UPDATE client_requests SET status = ?, price = ?, note = ?, cancellation_json = ? WHERE id = ?`)
    .run(status, price, note, cancellation ? JSON.stringify(cancellation) : null, existing.id);
}

// Write + income in one transaction, so a booking is never accepted without
// its income (or vice versa).
function saveClientRequest(id: string, body: any, actor: Actor) {
  db.transaction(() => {
    writeClientRequest(id, body, actor);
    syncBookingIncome(id);
  })();
}

app.post('/api/client-requests', (req, res) => {
  const id = randomUUID();
  saveClientRequest(id, req.body || {}, requireActorOrThrow(req));
  res.status(201).json({ id });
});

app.put('/api/client-requests/:id', (req, res) => {
  saveClientRequest(req.params.id, req.body || {}, requireActorOrThrow(req));
  res.json({ id: req.params.id });
});

// ---------------------------------------------------------------------------
// Hiring offers
// ---------------------------------------------------------------------------
// Offers (with salary amounts) are visible only to the manager and the artist.
app.get('/api/hiring-offers', (req, res) => {
  const actor = resolveActor(req);
  if (!actor) return res.json([]);
  const users = userIndex();
  const rows = db.prepare('SELECT * FROM hiring_offers WHERE manager_id = ? OR artist_id = ?').all(actor.id, actor.id) as any[];
  res.json(rows.map(o => ({
    id: o.id,
    managerId: o.manager_id,
    managerName: users.get(o.manager_id)?.name ?? 'مدیر سالن لجند',
    artistId: o.artist_id,
    artistName: users.get(o.artist_id)?.name ?? 'آرتیست لجندین',
    salonName: o.salon_name,
    message: o.message,
    offerAmount: o.offer_amount,
    status: o.status,
    createdAt: o.created_at,
  })));
});

function writeHiringOffer(id: string, b: any, actor: Actor) {
  const managerId = b.managerId ?? b.manager_id;
  const artistId = b.artistId ?? b.artist_id;
  const status = b.status || 'pending';
  if (!isNonEmptyString(managerId) || !isNonEmptyString(artistId)) throw new HttpError(400, 'managerId and artistId are required');
  if (!['pending', 'accepted', 'declined'].includes(status)) throw new HttpError(400, 'invalid status');
  const existing = db.prepare('SELECT * FROM hiring_offers WHERE id = ?').get(id) as any;
  // The manager writes the offer; only the artist answers it. Before, a manager
  // could mark their own offer accepted.
  let message = nz(b.message);
  let offerAmount = String(b.offerAmount ?? b.offer_amount ?? '');
  if (!existing) {
    if (actor.role !== 'manager' || actor.id !== managerId) throw new HttpError(403, 'پیشنهاد همکاری فقط توسط مدیر سالن ثبت می‌شود');
    if (status !== 'pending') throw new HttpError(400, 'پیشنهاد جدید باید در وضعیت «در انتظار» باشد');
    const artist = db.prepare('SELECT role FROM users WHERE id = ?').get(artistId) as any;
    if (artist?.role !== 'artist') throw new HttpError(400, 'پیشنهاد فقط برای آرتیست قابل ارسال است');
  } else if (actor.id === existing.artist_id) {
    if (status !== existing.status && existing.status !== 'pending') {
      throw new HttpError(403, 'به این پیشنهاد قبلاً پاسخ داده شده است');
    }
    message = existing.message;
    offerAmount = existing.offer_amount;
  } else if (actor.id === existing.manager_id) {
    if (status !== existing.status) throw new HttpError(403, 'پاسخ پیشنهاد با آرتیست است');
    if (existing.status !== 'pending') {
      message = existing.message;
      offerAmount = existing.offer_amount;
    }
  } else {
    throw new HttpError(403, 'اجازه دسترسی به این پیشنهاد را ندارید');
  }
  // Accepting an offer is what makes the artist staff of that salon; both
  // happen together or not at all (e.g. an artist still at another salon).
  const accepting = existing && existing.status === 'pending' && status === 'accepted';
  db.transaction(() => {
    db.prepare(`
      INSERT INTO hiring_offers (id, manager_id, artist_id, salon_name, message, offer_amount, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
      ON CONFLICT(id) DO UPDATE SET message = excluded.message, offer_amount = excluded.offer_amount, status = excluded.status
    `).run(id, existing?.manager_id ?? managerId, existing?.artist_id ?? artistId, nz(b.salonName ?? b.salon_name),
      message, offerAmount, status, nz(b.createdAt));
    if (accepting) linkToSalon(existing.artist_id, existing.manager_id, contractFromOffer(existing.offer_amount), { keepContractIfSameSalon: true });
  })();
}

app.post('/api/hiring-offers', (req, res) => {
  const id = randomUUID();
  writeHiringOffer(id, req.body || {}, requireActorOrThrow(req));
  res.status(201).json({ id });
});

app.put('/api/hiring-offers/:id', (req, res) => {
  writeHiringOffer(req.params.id, req.body || {}, requireActorOrThrow(req));
  res.json({ id: req.params.id });
});

// ---------------------------------------------------------------------------
// Discounted slots (cancellation recovery)
// ---------------------------------------------------------------------------
app.get('/api/discounted-slots', (_req, res) => {
  const rows = db.prepare('SELECT * FROM discounted_slots').all() as any[];
  res.json(rows.map(s => ({
    id: s.id,
    originalRequestId: s.original_request_id,
    artistId: s.artist_id,
    artistName: s.artist_name,
    salonName: s.salon_name,
    serviceType: s.service_type,
    date: s.date,
    time: s.time,
    originalPrice: s.original_price,
    discountedPrice: s.discounted_price,
    discountPercent: s.discount_percent,
    appCommissionPercent: s.app_commission_percent,
    status: s.status,
    claimedByClientId: s.claimed_by_client_id ?? undefined,
    createdAt: s.created_at,
  })));
});

function writeDiscountedSlot(id: string, b: any, actor: Actor) {
  const artistId = b.artistId ?? b.artist_id;
  const status = b.status || 'available';
  if (!isNonEmptyString(artistId)) throw new HttpError(400, 'artistId is required');
  if (!['available', 'claimed', 'expired'].includes(status)) throw new HttpError(400, 'invalid status');
  const discountPercent = b.discountPercent ?? b.discount_percent ?? 0;
  if (!Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > 100) throw new HttpError(400, 'invalid discountPercent');
  const originalRequestId = b.originalRequestId ?? b.original_request_id;
  const reqExists = originalRequestId ? db.prepare('SELECT 1 FROM client_requests WHERE id = ?').get(originalRequestId) : null;
  const claimedBy = b.claimedByClientId ?? b.claimed_by_client_id;
  const existing = db.prepare('SELECT * FROM discounted_slots WHERE id = ?').get(id) as any;
  const ownerId = existing?.artist_id ?? artistId;
  const isOwner = actor.id === ownerId || (actor.role === 'manager' && isManagerOf(actor.id, ownerId));
  const originalPrice = b.originalPrice ?? b.original_price ?? 0;
  const discountedPrice = b.discountedPrice ?? b.discounted_price ?? 0;
  const commission = b.appCommissionPercent ?? b.app_commission_percent ?? 0;

  if (!existing) {
    // Only the artist (or their salon manager) puts a slot on offer, for a
    // real future time that is free, at a sane price.
    if (!isOwner) throw new HttpError(403, 'فقط آرتیست یا مدیر سالن او می‌تواند نوبت تخفیفی ثبت کند');
    if (status !== 'available' || claimedBy) throw new HttpError(400, 'نوبت تخفیفی جدید باید آزاد باشد');
    if (!isNonNegativeInt(originalPrice) || !isNonNegativeInt(discountedPrice) || discountedPrice > originalPrice
      || !Number.isInteger(commission) || commission < 0 || commission > 100) {
      throw new HttpError(400, 'مبالغ نوبت تخفیفی نامعتبر است');
    }
    const date = normalizeShamsiDate(b.date);
    if (!date || !isSlotTime(b.time)) throw new HttpError(400, 'تاریخ و ساعت نوبت تخفیفی نامعتبر است');
    if (date < normalizeShamsiDate(getCurrentJalaliDateString())) throw new HttpError(400, 'تاریخ نوبت تخفیفی گذشته است');
    const busy = db.prepare(`SELECT 1 FROM client_requests WHERE target_id = ? AND preferred_date = ? AND preferred_time = ?
                             AND status IN ('pending', 'accepted')`).get(artistId, date, b.time);
    if (busy) throw new HttpError(409, 'این زمان رزرو شده است و نمی‌تواند به عنوان نوبت تخفیفی عرضه شود');
    b = { ...b, date };
  } else if (!isOwner) {
    // Claiming goes through POST /api/discounted-slots/:id/claim, which also
    // creates the booking; an unchanged echo from a stale tab is ignored.
    if (status === existing.status && (claimedBy || null) === existing.claimed_by_client_id) return;
    throw new HttpError(403, 'برای رزرو این نوبت از دکمه رزرو استفاده کنید');
  } else if (existing.status === 'claimed') {
    // A claimed slot belongs to that client; the owner cannot reassign or reopen it.
    if (status !== 'claimed' || (claimedBy || null) !== existing.claimed_by_client_id) {
      throw new HttpError(409, 'این نوبت توسط مشتری رزرو شده و قابل تغییر نیست');
    }
  } else if (status === 'claimed') {
    throw new HttpError(403, 'رزرو نوبت با مشتری است');
  }
  db.prepare(`
    INSERT INTO discounted_slots
      (id, original_request_id, artist_id, artist_name, salon_name, service_type, date, time, original_price, discounted_price, discount_percent, app_commission_percent, status, claimed_by_client_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET status = excluded.status, claimed_by_client_id = excluded.claimed_by_client_id
  `).run(id, reqExists ? originalRequestId : null, artistId, nz(b.artistName ?? b.artist_name), nz(b.salonName ?? b.salon_name),
    nz(b.serviceType ?? b.service_type), nz(b.date), nz(b.time), originalPrice, discountedPrice, discountPercent, commission,
    status, claimedBy || null);
}

/**
 * A client claims a discounted slot and books it in one transaction: if the
 * booking is refused (time taken, artist not accepting, date passed) the claim
 * is rolled back too. Before, these were two requests and a refused booking
 * left the slot claimed for good.
 */
app.post('/api/discounted-slots/:id/claim', (req, res) => {
  const actor = requireActorOrThrow(req);
  if (actor.role !== 'client') throw new HttpError(403, 'نوبت‌های تخفیف‌دار فقط توسط مشتریان رزرو می‌شوند');
  const requestId = randomUUID();
  db.transaction(() => {
    const slot = db.prepare('SELECT * FROM discounted_slots WHERE id = ?').get(req.params.id) as any;
    if (!slot) throw new HttpError(404, 'نوبت تخفیفی پیدا نشد');
    const claimed = db.prepare(`UPDATE discounted_slots SET status = 'claimed', claimed_by_client_id = ? WHERE id = ? AND status = 'available'`)
      .run(actor.id, slot.id);
    if (claimed.changes === 0) throw new HttpError(409, 'این نوبت قبلاً رزرو شده یا منقضی شده است');
    const owner = db.prepare('SELECT role, name, salon_name FROM users WHERE id = ?').get(slot.artist_id) as any;
    const client = db.prepare('SELECT name, phone FROM users WHERE id = ?').get(actor.id) as any;
    writeClientRequest(requestId, {
      clientId: actor.id,
      clientName: client?.name,
      clientPhone: client?.phone,
      targetId: slot.artist_id,
      targetName: slot.artist_name || owner?.name,
      targetType: owner?.role === 'manager' ? 'salon' : 'artist',
      serviceType: slot.service_type || 'نوبت تخفیف‌دار',
      preferredDate: slot.date,
      preferredTime: slot.time,
      note: 'این نوبت از بخش خدمات تخفیف‌دار رزرو شده است.',
      status: 'pending',
    }, actor);
    syncBookingIncome(requestId);
  })();
  res.status(201).json({ id: requestId });
});

app.post('/api/discounted-slots', (req, res) => {
  const id = randomUUID();
  writeDiscountedSlot(id, req.body || {}, requireActorOrThrow(req));
  res.status(201).json({ id });
});

app.put('/api/discounted-slots/:id', (req, res) => {
  writeDiscountedSlot(req.params.id, req.body || {}, requireActorOrThrow(req));
  res.json({ id: req.params.id });
});

// ---------------------------------------------------------------------------
// Posts + comments
// ---------------------------------------------------------------------------
const DEFAULT_AVATAR = '/images/stock/photo-1535713875002-d1d0cf377fde.jpg';

app.get('/api/posts', (_req, res) => {
  const users = db.prepare('SELECT id, name, avatar, role FROM users').all() as any[];
  const byId = new Map(users.map(u => [u.id, u]));
  const author = (id: string) => byId.get(id) || { name: 'کاربر لجندین', avatar: DEFAULT_AVATAR, role: 'client' };
  const comments = db.prepare('SELECT * FROM comments ORDER BY created_at').all() as any[];
  const commentsByPost = new Map<string, any[]>();
  for (const c of comments) {
    if (!commentsByPost.has(c.post_id)) commentsByPost.set(c.post_id, []);
    const a = author(c.author_id);
    commentsByPost.get(c.post_id)!.push({
      id: c.id, authorId: c.author_id, authorName: a.name, authorAvatar: a.avatar || DEFAULT_AVATAR,
      authorRole: a.role || 'client', content: c.content, createdAt: c.created_at, likesCount: 0, likedBy: [],
    });
  }
  const posts = db.prepare('SELECT * FROM posts ORDER BY created_at DESC').all() as any[];
  res.json(posts.map(p => {
    const a = author(p.author_id);
    const likedBy = safeJson<string[]>(p.liked_by_json, []);
    return {
      id: p.id, authorId: p.author_id, authorName: a.name, authorAvatar: a.avatar || DEFAULT_AVATAR,
      authorRole: a.role || 'client', content: p.content, image: p.image ?? undefined, tag: p.tag ?? undefined,
      likesCount: likedBy.length || p.likes_count || 0, likedBy, createdAt: p.created_at,
      comments: commentsByPost.get(p.id) || [],
    };
  }));
});

function writePost(id: string, b: any, actor: Actor) {
  const existing = db.prepare('SELECT * FROM posts WHERE id = ?').get(id) as any;
  const authorId = existing?.author_id ?? (b.authorId ?? b.author_id);
  if (!existing && authorId !== actor.id) throw new HttpError(403, 'پست فقط به نام خودتان قابل انتشار است');
  const isAuthor = actor.id === authorId;
  // Non-authors may only like/comment; the content stays the author's.
  const content = isAuthor ? b.content : existing?.content;
  if (!isNonEmptyString(content, 10000)) throw new HttpError(400, 'content is required');
  const likedBy: string[] = Array.isArray(b.likedBy) ? [...new Set<string>(b.likedBy.filter((x: unknown) => typeof x === 'string'))] : safeJson(existing?.liked_by_json, []);
  db.transaction(() => {
    db.prepare(`
      INSERT INTO posts (id, author_id, content, image, tag, likes_count, liked_by_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
      ON CONFLICT(id) DO UPDATE SET content = excluded.content, image = excluded.image, tag = excluded.tag,
        likes_count = excluded.likes_count, liked_by_json = excluded.liked_by_json
    `).run(id, authorId, content, isAuthor ? nz(b.image) : existing?.image ?? null, isAuthor ? nz(b.tag) : existing?.tag ?? null,
      // The server's clock, as an ISO timestamp the feed formats as relative time.
      likedBy.length, JSON.stringify(likedBy), existing ? existing.created_at : new Date().toISOString());
    if (Array.isArray(b.comments)) {
      const known = new Set((db.prepare('SELECT id FROM comments WHERE post_id = ?').all(id) as any[]).map(r => r.id));
      const ins = db.prepare('INSERT INTO comments (id, post_id, author_id, content, created_at) VALUES (?, ?, ?, ?, COALESCE(?, datetime(\'now\')))');
      for (const c of b.comments) {
        // Only append the caller's own new comments; never rewrite others'.
        if (!c?.id || known.has(c.id) || c.authorId !== actor.id || !isNonEmptyString(c.content, 4000)) continue;
        ins.run(c.id, id, actor.id, c.content, new Date().toISOString());
      }
    }
  })();
}

app.post('/api/posts', (req, res) => {
  const id = randomUUID();
  writePost(id, req.body || {}, requireActorOrThrow(req));
  res.status(201).json({ id });
});

app.put('/api/posts/:id', (req, res) => {
  writePost(req.params.id, req.body || {}, requireActorOrThrow(req));
  res.json({ id: req.params.id });
});

app.delete('/api/posts/:id', (req, res) => {
  const actor = requireActorOrThrow(req);
  db.prepare('DELETE FROM posts WHERE id = ? AND author_id = ?').run(req.params.id, actor.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Services, reviews, leave requests, misc
// ---------------------------------------------------------------------------
app.get('/api/services', (_req, res) => {
  const rows = db.prepare('SELECT * FROM services').all() as any[];
  res.json(rows.map(s => ({ id: s.id, parentServiceId: s.parent_service_id, name: s.name, durationMinutes: s.duration_minutes, price: s.price })));
});

app.get('/api/reviews', (_req, res) => {
  const rows = db.prepare('SELECT * FROM reviews').all() as any[];
  res.json(rows.map(r => ({ id: r.id, userId: r.user_id, reviewerName: r.reviewer_name, reviewerAvatar: r.reviewer_avatar, rating: r.rating, comment: r.comment, createdAt: r.created_at })));
});

// Leave requests: staff see their own, a manager sees their staff's.
function visibleLeaveRows(actor: Actor): any[] {
  const rows = db.prepare('SELECT * FROM leave_requests').all() as any[];
  return rows.filter(l => l.staff_id === actor.id || (actor.role === 'manager' && isManagerOf(actor.id, l.staff_id)));
}

app.get('/api/leave-requests', (req, res) => {
  const actor = resolveActor(req);
  if (!actor) return res.json([]);
  const rows = visibleLeaveRows(actor);
  res.json(rows.map(l => ({ id: l.id, staffId: l.staff_id, startDate: l.start_date, endDate: l.end_date, requiresApproval: Boolean(l.requires_approval), status: l.status, note: l.note ?? undefined })));
});

app.post('/api/leave-requests', (req, res) => {
  const b = req.body || {};
  const staffId = b.staff_id ?? b.staffId;
  const startDate = b.start_date ?? b.startDate;
  const status = b.status || 'logged';
  if (!isNonEmptyString(staffId) || !isNonEmptyString(startDate, 20)) return res.status(400).json({ error: 'Missing required fields' });
  if (!['pending', 'accepted', 'declined', 'logged'].includes(status)) return res.status(400).json({ error: 'invalid status' });
  const actor = requireActorOrThrow(req);
  const id = b.id || randomUUID();
  const existing = db.prepare('SELECT * FROM leave_requests WHERE id = ?').get(id) as any;
  const owner = existing?.staff_id ?? staffId;
  if (owner !== staffId) throw new HttpError(403, 'اجازه تغییر این درخواست را ندارید');
  const isManager = actor.role === 'manager' && isManagerOf(actor.id, owner);
  if (actor.id !== owner && !isManager) throw new HttpError(403, 'اجازه ثبت مرخصی برای این شخص را ندارید');
  // Staff file requests; approving or declining is the manager's decision.
  if (!isManager) {
    const decided = existing && ['accepted', 'declined'].includes(existing.status);
    if (decided ? status !== existing.status : !['pending', 'logged'].includes(status)) {
      throw new HttpError(403, 'تأیید یا رد مرخصی با مدیر سالن است');
    }
  }
  db.prepare(`
    INSERT OR REPLACE INTO leave_requests (id, staff_id, start_date, end_date, requires_approval, status, note)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, staffId, startDate, (b.end_date ?? b.endDate) || startDate, (b.requires_approval ?? b.requiresApproval) ? 1 : 0, status, nz(b.note));
  res.status(201).json({ id });
});

app.delete('/api/leave-requests/:id', (req, res) => {
  const actor = requireActorOrThrow(req);
  const row = db.prepare('SELECT staff_id FROM leave_requests WHERE id = ?').get(req.params.id) as any;
  if (row && row.staff_id !== actor.id && !(actor.role === 'manager' && isManagerOf(actor.id, row.staff_id))) {
    throw new HttpError(403, 'اجازه حذف این درخواست را ندارید');
  }
  db.prepare('DELETE FROM leave_requests WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// A salon sees its own discounts; a client sees general ones and those addressed to them.
app.get('/api/discounts', (req, res) => {
  const actor = resolveActor(req);
  if (!actor) return res.json([]);
  res.json(db.prepare('SELECT * FROM discounts WHERE salon_id = ? OR target_client_id = ? OR target_client_id IS NULL').all(actor.id, actor.id));
});

// ---------------------------------------------------------------------------
// AI assistant — the frontend has always called this, but it never existed.
// ---------------------------------------------------------------------------
// Express 4 does not catch rejected promises, so async handlers forward errors explicitly.
const asyncHandler = (fn: (req: express.Request, res: express.Response) => Promise<unknown>) =>
  (req: express.Request, res: express.Response, next: express.NextFunction) => { fn(req, res).catch(next); };

app.get('/api/chat/status', (_req, res) => {
  res.json(assistantStatus());
});

app.post('/api/chat', asyncHandler(async (req, res) => {
  const { messages } = req.body || {};
  if (!Array.isArray(messages) || messages.length === 0) return res.status(400).json({ error: 'messages is required' });

  // Every message is a paid Gemini call, so anonymous callers are refused.
  const actor = requireActorOrThrow(req);
  // Not configured, or Gemini failed recently: say so without using quota.
  assertAssistantAvailable();
  // Clients need active VIP; every account has an hourly cap (paid API).
  const usageId = admitChatRequest(actor);
  const role = actor.role;

  // Ground the model in server-side data rather than whatever the client sends.
  let context = '';
  if (actor?.role === 'manager') {
    context = `خلاصه CRM سالن (داده واقعی):\n${JSON.stringify(getCrmSnapshot(actor.id))}`;
  } else {
    const services = db.prepare('SELECT name, price, duration_minutes FROM services WHERE price > 0').all();
    context = `فهرست خدمات و قیمت‌ها (تومان):\n${JSON.stringify(services)}`;
  }

  const systemInstruction = role === 'manager'
    ? `تو «دستیار تحلیلی و مدیریتی لجندین» هستی؛ مشاور کسب‌وکار سالن‌های زیبایی در ایران. پاسخ‌ها کوتاه، کاربردی و به فارسی باشد. بر اساس داده‌های CRM پیشنهاد عملی برای نگهداشت مشتری، افزایش درآمد و مدیریت پرسنل بده. عدد اختراع نکن.\n\n${context}`
    : `تو «مشاور هوشمند زیبایی و استایل لجندین» هستی. به فارسی، صمیمی و کوتاه پاسخ بده. در توصیه‌های پوستی و شیمیایی احتیاط کن و در موارد پزشکی به متخصص ارجاع بده.\n\n${context}`;

  // Gemini expects alternating turns starting with the user.
  const turns = messages
    .slice(-20)
    .filter((m: any) => m && typeof m.content === 'string' && m.content.trim())
    .map((m: any) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content.slice(0, 4000) }] }));
  while (turns.length && turns[0].role !== 'user') turns.shift();
  if (!turns.length) return res.status(400).json({ error: 'no user message' });

  let text: string | undefined;
  try {
    const response = await getGeminiClient().models.generateContent({
      model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      contents: turns,
      config: { systemInstruction, temperature: 0.6 },
    });
    text = response.text;
    markAssistantUp();
  } catch (err) {
    // Network block, region refusal, timeout or provider quota: refund the
    // user's allowance and pause the assistant briefly (see assistant.ts).
    console.error('[assistant] Gemini call failed:', (err as Error).message);
    refundChatRequest(usageId);
    if (isServiceFailure(err)) markAssistantDown();
    throw new HttpError(503, ASSISTANT_UNAVAILABLE);
  }
  res.json({ content: text || 'پاسخی دریافت نشد.' });
}));

// ---------------------------------------------------------------------------
// CRM
// ---------------------------------------------------------------------------
app.use(crmRouter);

// Unknown API routes return JSON 404 instead of falling through to the SPA.
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Central error handler: no stack traces to clients, constraint errors -> 400.
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'حجم درخواست بیش از حد مجاز است' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' });
  if (err instanceof multer.MulterError) return res.status(400).json({ error: err.message });
  if (typeof err?.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT')) {
    return res.status(400).json({ error: 'داده نامعتبر یا ارجاع به رکورد ناموجود' });
  }
  console.error(err);
  res.status(500).json({ error: 'خطای داخلی سرور' });
});

// On Vercel the app runs as a serverless function (api/index.js): Vercel's CDN
// serves dist/, and there is no long-lived process for listen() or schedulers.
const onVercel = Boolean(process.env.VERCEL);

async function startServer() {
  // Demo accounts (fake 0912… numbers, sample bookings) only go into an empty
  // database in development, or in production when SEED_DEMO_DATA=true is set
  // explicitly (e.g. a staging/demo server).
  const seedDemo = process.env.NODE_ENV !== 'production' || process.env.SEED_DEMO_DATA === 'true';
  if (seedDemo) {
    try {
      seedDatabase();
    } catch (err) {
      console.error("Database seed error on startup:", err);
    }
  }
  // The service catalogue is not demo data: every server, production included,
  // gets the current services and default prices (src/serviceCatalog.ts).
  try {
    const { removed } = syncServiceCatalog();
    if (removed) console.log(`[services] catalogue synced, removed ${removed} unused old row(s)`);
  } catch (err) {
    console.error("Service catalogue sync error on startup:", err);
  }

  if (onVercel) {
    // Static files and the SPA fallback are routed by vercel.json.
  } else if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    // build/server.cjs sits beside dist/, so this works from any working directory.
    const distPath = typeof __dirname !== 'undefined' ? path.join(__dirname, '..', 'dist') : path.join(process.cwd(), 'dist');
    // Files under assets/ carry a content hash in their name, so browsers may
    // keep them for a year. Everything else (index.html, icons) is revalidated
    // on each visit so a deploy shows up at once.
    const assetsDir = path.join(distPath, 'assets') + path.sep;
    // Bundled demo pictures never change under the same name: cache for 30 days.
    const stockDir = path.join(distPath, 'images', 'stock') + path.sep;
    app.use(express.static(distPath, {
      setHeaders: (res, file) => {
        res.setHeader('Cache-Control', file.startsWith(assetsDir)
          ? 'public, max-age=31536000, immutable'
          : file.startsWith(stockDir) ? 'public, max-age=2592000' : 'no-cache');
      },
    }));
    // A missing hashed asset (old tab after a deploy) must 404, not get the
    // HTML page, which the browser would then fail to run as a script.
    app.get('/assets/*', (_req, res) => res.status(404).end());
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const sms = getSmsProvider();
  if (isOtpDevMode()) {
    console.warn(`[auth] OTP dev mode: no SMS provider connected. Login codes are printed below and the fixed code ${devOtpCode()} is accepted. Never run like this in production.`);
  } else if (sms.name === 'log-only') {
    console.error('[auth] WARNING: NODE_ENV=production but no SMS provider is configured. Users cannot receive login codes. See docs/SMS_SETUP.md.');
  }
  if (isTestLoginEnabled()) {
    console.warn('[auth] WARNING: TEST_LOGIN is on. Phones 111/112/113 log into a manager/artist/client account with NO code. Never leave this on for a public server.');
  }

  // Nightly SQLite copy with retention (production only; dev data is reseedable).
  if (onVercel) return;

  if (process.env.NODE_ENV === "production") {
    scheduleNightlyBackup();
    scheduleReminders();
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST}:${PORT}`);
    console.log(`Upload root: ${UPLOAD_ROOT}`);
    console.log(`Database: ${process.env.DB_PATH || path.join(process.cwd(), 'data', 'legendin.db')}`);
  });
}

startServer();

export default app;
