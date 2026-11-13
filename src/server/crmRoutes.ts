import express from 'express';
import { randomUUID } from 'crypto';
import { db } from './db';
import { requireActor, requireSalonManager } from './auth';
import {
  SEGMENTS,
  Segment,
  CrmRequest,
  CustomerMetrics,
  computeCustomerMetrics,
  daysUntilBirthday,
  loyaltyTier,
  parseShamsi,
  renderTemplate,
  todayUtc,
} from './crm';
import { safeJson } from './mappers';
import { getSmsProvider } from './sms';

/**
 * CRM API. Every route is tenant-scoped: the salon id comes from the
 * authenticated manager (req.salonId), and every query filters by it.
 */
export const crmRouter = express.Router();

interface SalonContext {
  salonId: string;
  salonName: string;
  staff: Map<string, { id: string; name: string }>;
  clients: Map<string, { id: string; name: string; phone: string; avatar: string | null; city: string | null; profile: any }>;
  requestsByClient: Map<string, CrmRequest[]>;
  priceOf: (r: CrmRequest) => number;
}

function loadSalonContext(salonId: string): SalonContext {
  const users = db.prepare('SELECT id, name, role, phone, avatar, city, salon_name, profile_json FROM users').all() as any[];
  const salonRow = users.find(u => u.id === salonId);
  const staff = new Map<string, { id: string; name: string }>();
  for (const u of users) {
    if (u.role === 'artist' || u.role === 'service-staff') {
      if (safeJson<any>(u.profile_json, {}).managerId === salonId) staff.set(u.id, { id: u.id, name: u.name });
    }
  }

  // Requests addressed to the salon itself or to one of its staff.
  const targets = [salonId, ...staff.keys()];
  const placeholders = targets.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT * FROM client_requests WHERE target_id IN (${placeholders})`)
    .all(...targets) as any[];

  const requestsByClient = new Map<string, CrmRequest[]>();
  for (const r of rows) {
    const req: CrmRequest = {
      id: r.id,
      clientId: r.client_id,
      targetId: r.target_id,
      serviceType: r.service_type,
      serviceId: r.service_id,
      preferredDate: r.preferred_date,
      status: r.status,
      price: r.price,
    };
    if (!requestsByClient.has(req.clientId)) requestsByClient.set(req.clientId, []);
    requestsByClient.get(req.clientId)!.push(req);
  }

  // Clients that have a CRM profile in this salon (e.g. added manually) or
  // were marked loyal by this salon are customers even without bookings.
  const profiled = new Set(
    (db.prepare('SELECT client_id FROM crm_customer_profiles WHERE salon_id = ?').all(salonId) as any[]).map(r => r.client_id),
  );
  const clients = new Map<string, any>();
  for (const u of users) {
    const profile = safeJson<any>(u.profile_json, {});
    const loyalHere = Array.isArray(profile.loyalToStaffIds) && profile.loyalToStaffIds.some((id: string) => targets.includes(id));
    if (requestsByClient.has(u.id) || profiled.has(u.id) || (u.role === 'client' && loyalHere)) {
      if (u.id === salonId || u.id === 'guest' || staff.has(u.id)) continue;
      clients.set(u.id, { id: u.id, name: u.name, phone: u.phone, avatar: u.avatar, city: u.city, profile });
    }
  }

  const services = db.prepare('SELECT id, name, price FROM services').all() as any[];
  const priceById = new Map(services.map(s => [s.id, s.price || 0]));
  const priceByName = new Map(services.map(s => [s.name, s.price || 0]));
  const priceOf = (r: CrmRequest) =>
    (r.price && r.price > 0 ? r.price : undefined) ??
    (r.serviceId ? priceById.get(r.serviceId) : undefined) ??
    priceByName.get(r.serviceType) ??
    0;

  return {
    salonId,
    salonName: salonRow?.salon_name || salonRow?.name || 'سالن',
    staff,
    clients,
    requestsByClient,
    priceOf,
  };
}

function loyaltyAdjustments(salonId: string): Map<string, number> {
  const rows = db
    .prepare('SELECT client_id, SUM(points) AS total FROM crm_loyalty_ledger WHERE salon_id = ? GROUP BY client_id')
    .all(salonId) as any[];
  return new Map(rows.map(r => [r.client_id, r.total || 0]));
}

function crmProfiles(salonId: string): Map<string, any> {
  const rows = db.prepare('SELECT * FROM crm_customer_profiles WHERE salon_id = ?').all(salonId) as any[];
  return new Map(rows.map(r => [r.client_id, r]));
}

function openFollowUps(salonId: string): Map<string, any[]> {
  const rows = db
    .prepare(
      `SELECT * FROM crm_interactions
       WHERE salon_id = ? AND type = 'follow_up' AND completed_at IS NULL
       ORDER BY due_date`,
    )
    .all(salonId) as any[];
  const map = new Map<string, any[]>();
  for (const r of rows) {
    if (!map.has(r.client_id)) map.set(r.client_id, []);
    map.get(r.client_id)!.push(r);
  }
  return map;
}

function buildCustomerList(ctx: SalonContext) {
  const today = todayUtc();
  const adjustments = loyaltyAdjustments(ctx.salonId);
  const profiles = crmProfiles(ctx.salonId);
  const followUps = openFollowUps(ctx.salonId);

  return [...ctx.clients.values()].map(c => {
    const metrics: CustomerMetrics = computeCustomerMetrics(c.id, ctx.requestsByClient.get(c.id) || [], ctx.priceOf, today);
    const p = profiles.get(c.id);
    const points = Math.max(0, metrics.pointsEarned + (adjustments.get(c.id) || 0));
    const pending = followUps.get(c.id) || [];
    const overdueFollowUps = pending.filter(f => {
      const d = parseShamsi(f.due_date);
      return d !== null && d.getTime() < today.getTime();
    }).length;
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      avatar: c.avatar,
      city: c.city,
      ...metrics,
      favoriteArtistName: metrics.favoriteArtistId
        ? ctx.staff.get(metrics.favoriteArtistId)?.name ?? (metrics.favoriteArtistId === ctx.salonId ? ctx.salonName : undefined)
        : undefined,
      segmentLabel: SEGMENTS[metrics.segment].label,
      nextBestAction: SEGMENTS[metrics.segment].action,
      points,
      tier: loyaltyTier(points),
      tags: safeJson<string[]>(p?.tags_json, []),
      birthday: p?.birthday ?? null,
      daysUntilBirthday: daysUntilBirthday(p?.birthday, today),
      marketingConsent: Boolean(p?.marketing_consent),
      openFollowUps: pending.length,
      overdueFollowUps,
    };
  });
}

type CustomerRow = ReturnType<typeof buildCustomerList>[number];

function summarize(customers: CustomerRow[]) {
  const withVisits = customers.filter(c => c.totalVisits > 0);
  const repeat = withVisits.filter(c => c.totalVisits >= 2);
  const active = withVisits.filter(c => (c.daysSinceLastVisit ?? Infinity) <= 90);
  const atRisk = customers.filter(c => c.segment === 'at_risk');
  const segments = Object.fromEntries(
    (Object.keys(SEGMENTS) as Segment[]).map(s => [s, customers.filter(c => c.segment === s).length]),
  ) as Record<Segment, number>;
  const lifetime = withVisits.reduce((s, c) => s + c.lifetimeSpend, 0);
  return {
    totalCustomers: customers.length,
    activeCustomers: active.length,
    repeatRate: withVisits.length ? repeat.length / withVisits.length : 0,
    averageLifetimeValue: withVisits.length ? Math.round(lifetime / withVisits.length) : 0,
    revenueLast365: customers.reduce((s, c) => s + c.spendLast365, 0),
    // Annual value at stake if at-risk clients churn.
    revenueAtRisk: atRisk.reduce((s, c) => s + c.spendLast365, 0),
    atRiskCount: atRisk.length,
    rebookingOverdueCount: customers.filter(c => c.rebookingOverdue).length,
    upcomingBirthdays: customers.filter(c => c.daysUntilBirthday !== null && c.daysUntilBirthday <= 14).length,
    openFollowUps: customers.reduce((s, c) => s + c.openFollowUps, 0),
    overdueFollowUps: customers.reduce((s, c) => s + c.overdueFollowUps, 0),
    consentedCustomers: customers.filter(c => c.marketingConsent).length,
    segments,
  };
}

const segmentMeta = () =>
  (Object.keys(SEGMENTS) as Segment[]).map(key => ({ key, ...SEGMENTS[key] }));

function assertCustomer(ctx: SalonContext, clientId: string, res: express.Response): boolean {
  if (!ctx.clients.has(clientId)) {
    // Also allow adding a brand-new customer if the user exists and is a client.
    const u = db.prepare("SELECT id FROM users WHERE id = ? AND role = 'client'").get(clientId);
    if (!u) {
      res.status(404).json({ error: 'مشتری در این سالن یافت نشد' });
      return false;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Manager routes
// ---------------------------------------------------------------------------

crmRouter.get('/api/crm/summary', requireSalonManager, (req, res) => {
  const ctx = loadSalonContext(req.salonId!);
  const customers = buildCustomerList(ctx);
  res.json({ salonName: ctx.salonName, ...summarize(customers), segmentMeta: segmentMeta() });
});

crmRouter.get('/api/crm/customers', requireSalonManager, (req, res) => {
  const ctx = loadSalonContext(req.salonId!);
  let customers = buildCustomerList(ctx);
  const segment = typeof req.query.segment === 'string' ? req.query.segment : '';
  if (segment) customers = customers.filter(c => c.segment === segment);
  customers.sort((a, b) => b.spendLast365 - a.spendLast365 || b.lifetimeSpend - a.lifetimeSpend);
  res.json(customers);
});

crmRouter.get('/api/crm/customers/:clientId', requireSalonManager, (req, res) => {
  const salonId = req.salonId!;
  const ctx = loadSalonContext(salonId);
  const customer = buildCustomerList(ctx).find(c => c.id === req.params.clientId);
  if (!customer) return res.status(404).json({ error: 'مشتری در این سالن یافت نشد' });

  const profile = db
    .prepare('SELECT * FROM crm_customer_profiles WHERE salon_id = ? AND client_id = ?')
    .get(salonId, customer.id) as any;
  const interactions = db
    .prepare('SELECT * FROM crm_interactions WHERE salon_id = ? AND client_id = ? ORDER BY created_at DESC')
    .all(salonId, customer.id);
  const loyalty = db
    .prepare('SELECT * FROM crm_loyalty_ledger WHERE salon_id = ? AND client_id = ? ORDER BY created_at DESC')
    .all(salonId, customer.id);
  const history = (ctx.requestsByClient.get(customer.id) || [])
    .map(r => ({
      ...r,
      price: ctx.priceOf(r),
      staffName: ctx.staff.get(r.targetId)?.name ?? ctx.salonName,
    }))
    .sort((a, b) => (parseShamsi(b.preferredDate)?.getTime() ?? 0) - (parseShamsi(a.preferredDate)?.getTime() ?? 0));

  res.json({
    ...customer,
    notes: profile?.notes ?? '',
    preferredArtistId: profile?.preferred_artist_id ?? null,
    suggestedMessage: renderTemplate(SEGMENTS[customer.segment].template, {
      name: customer.name,
      salon: ctx.salonName,
      points: customer.points,
    }),
    staff: [...ctx.staff.values()],
    history,
    interactions,
    loyaltyLedger: loyalty,
  });
});

crmRouter.put('/api/crm/customers/:clientId/profile', requireSalonManager, (req, res) => {
  const salonId = req.salonId!;
  const clientId = req.params.clientId;
  const ctx = loadSalonContext(salonId);
  if (!assertCustomer(ctx, clientId, res)) return;

  const { tags, notes, birthday, preferredArtistId, marketingConsent } = req.body || {};
  if (tags !== undefined && (!Array.isArray(tags) || tags.some((t: unknown) => typeof t !== 'string' || t.length > 40))) {
    return res.status(400).json({ error: 'برچسب‌ها نامعتبر است' });
  }
  if (birthday && daysUntilBirthday(birthday) === null) {
    return res.status(400).json({ error: 'تاریخ تولد نامعتبر است (مثال: 1375/06/21 یا 06/21)' });
  }
  if (preferredArtistId && !ctx.staff.has(preferredArtistId)) {
    return res.status(400).json({ error: 'آرتیست انتخاب شده عضو این سالن نیست' });
  }

  const existing = db
    .prepare('SELECT * FROM crm_customer_profiles WHERE salon_id = ? AND client_id = ?')
    .get(salonId, clientId) as any;
  db.prepare(
    `INSERT INTO crm_customer_profiles (salon_id, client_id, tags_json, notes, birthday, preferred_artist_id, marketing_consent, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(salon_id, client_id) DO UPDATE SET
       tags_json = excluded.tags_json, notes = excluded.notes, birthday = excluded.birthday,
       preferred_artist_id = excluded.preferred_artist_id, marketing_consent = excluded.marketing_consent,
       updated_at = excluded.updated_at`,
  ).run(
    salonId,
    clientId,
    JSON.stringify(tags !== undefined ? [...new Set(tags.map((t: string) => t.trim()).filter(Boolean))] : safeJson(existing?.tags_json, [])),
    notes !== undefined ? String(notes).slice(0, 4000) : existing?.notes ?? null,
    birthday !== undefined ? birthday || null : existing?.birthday ?? null,
    preferredArtistId !== undefined ? preferredArtistId || null : existing?.preferred_artist_id ?? null,
    marketingConsent !== undefined ? (marketingConsent ? 1 : 0) : existing?.marketing_consent ?? 0,
  );
  res.json({ ok: true });
});

const INTERACTION_TYPES = ['note', 'call', 'sms', 'visit', 'follow_up'];

crmRouter.post('/api/crm/customers/:clientId/interactions', requireSalonManager, (req, res) => {
  const salonId = req.salonId!;
  const clientId = req.params.clientId;
  const ctx = loadSalonContext(salonId);
  if (!assertCustomer(ctx, clientId, res)) return;

  const { type, content, dueDate } = req.body || {};
  if (!INTERACTION_TYPES.includes(type)) return res.status(400).json({ error: 'نوع تعامل نامعتبر است' });
  if (typeof content !== 'string' || !content.trim()) return res.status(400).json({ error: 'متن تعامل الزامی است' });
  if (type === 'follow_up' && !parseShamsi(dueDate)) {
    return res.status(400).json({ error: 'برای پیگیری، تاریخ سررسید معتبر لازم است' });
  }
  const id = randomUUID();
  db.prepare(
    `INSERT INTO crm_interactions (id, salon_id, client_id, type, content, due_date, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, salonId, clientId, type, content.trim().slice(0, 2000), type === 'follow_up' ? dueDate : null, req.actor!.id);
  res.status(201).json({ id });
});

crmRouter.patch('/api/crm/interactions/:id', requireSalonManager, (req, res) => {
  const completed = Boolean(req.body?.completed);
  // salon_id in the WHERE clause: a manager can never touch another salon's rows.
  const result = db
    .prepare(
      `UPDATE crm_interactions SET completed_at = ${completed ? "datetime('now')" : 'NULL'}
       WHERE id = ? AND salon_id = ?`,
    )
    .run(req.params.id, req.salonId!);
  if (result.changes === 0) return res.status(404).json({ error: 'یافت نشد' });
  res.json({ ok: true });
});

crmRouter.delete('/api/crm/interactions/:id', requireSalonManager, (req, res) => {
  const result = db.prepare('DELETE FROM crm_interactions WHERE id = ? AND salon_id = ?').run(req.params.id, req.salonId!);
  if (result.changes === 0) return res.status(404).json({ error: 'یافت نشد' });
  res.json({ ok: true });
});

crmRouter.post('/api/crm/customers/:clientId/loyalty', requireSalonManager, (req, res) => {
  const salonId = req.salonId!;
  const clientId = req.params.clientId;
  const ctx = loadSalonContext(salonId);
  if (!assertCustomer(ctx, clientId, res)) return;

  const { points, reason, idempotencyKey } = req.body || {};
  if (!Number.isInteger(points) || points === 0 || Math.abs(points) > 10_000) {
    return res.status(400).json({ error: 'تعداد امتیاز باید عدد صحیح غیرصفر باشد' });
  }
  if (typeof reason !== 'string' || !reason.trim()) return res.status(400).json({ error: 'علت تغییر امتیاز الزامی است' });

  const customer = buildCustomerList(ctx).find(c => c.id === clientId);
  const balance = customer?.points ?? 0;
  if (points < 0 && balance + points < 0) {
    return res.status(400).json({ error: `موجودی امتیاز کافی نیست (موجودی: ${balance})` });
  }
  try {
    db.prepare(
      `INSERT INTO crm_loyalty_ledger (id, salon_id, client_id, points, reason, idempotency_key, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(randomUUID(), salonId, clientId, points, reason.trim().slice(0, 200), idempotencyKey || null, req.actor!.id);
  } catch (e: any) {
    if (String(e?.code).startsWith('SQLITE_CONSTRAINT') && idempotencyKey) {
      return res.json({ ok: true, duplicate: true, balance }); // retry of an already-applied change
    }
    throw e;
  }
  res.status(201).json({ ok: true, balance: balance + points });
});

crmRouter.get('/api/crm/campaigns/preview', requireSalonManager, (req, res) => {
  const segment = String(req.query.segment || '') as Segment;
  if (!(segment in SEGMENTS)) return res.status(400).json({ error: 'بخش مشتریان نامعتبر است' });
  const ctx = loadSalonContext(req.salonId!);
  const inSegment = buildCustomerList(ctx).filter(c => c.segment === segment);
  const recipients = inSegment.filter(c => c.marketingConsent);
  res.json({
    segment,
    label: SEGMENTS[segment].label,
    template: SEGMENTS[segment].template,
    segmentSize: inSegment.length,
    excludedNoConsent: inSegment.length - recipients.length,
    recipients: recipients.map(c => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      message: renderTemplate(SEGMENTS[segment].template, { name: c.name, salon: ctx.salonName, points: c.points }),
    })),
  });
});

crmRouter.post('/api/crm/campaigns', requireSalonManager, (req, res, next) => sendCampaign(req, res).catch(next));

async function sendCampaign(req: express.Request, res: express.Response) {
  const salonId = req.salonId!;
  const { segment, message, channel = 'sms' } = req.body || {};
  if (!(segment in SEGMENTS)) return res.status(400).json({ error: 'بخش مشتریان نامعتبر است' });
  if (!['sms', 'in_app'].includes(channel)) return res.status(400).json({ error: 'کانال نامعتبر است' });
  if (typeof message !== 'string' || !message.trim() || message.length > 500) {
    return res.status(400).json({ error: 'متن پیام الزامی است (حداکثر ۵۰۰ نویسه)' });
  }
  const ctx = loadSalonContext(salonId);
  // Only clients who opted in are ever contacted.
  const recipients = buildCustomerList(ctx).filter(c => c.segment === segment && c.marketingConsent);
  const campaignId = randomUUID();
  const sms = getSmsProvider();

  const rendered = recipients.map(c => ({
    c,
    text: renderTemplate(message.trim(), { name: c.name, salon: ctx.salonName, points: c.points }),
  }));
  if (channel === 'sms') {
    for (const { c, text } of rendered) await sms.send(c.phone, text);
  }
  db.transaction(() => {
    db.prepare(
      `INSERT INTO crm_campaigns (id, salon_id, segment, channel, message, recipient_count, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(campaignId, salonId, segment, channel, message.trim(), recipients.length, req.actor!.id);
    const ins = db.prepare(
      `INSERT INTO crm_interactions (id, salon_id, client_id, type, content, created_by) VALUES (?, ?, ?, 'campaign', ?, ?)`,
    );
    for (const { c, text } of rendered) ins.run(randomUUID(), salonId, c.id, text, req.actor!.id);
  })();
  res.status(201).json({ id: campaignId, recipientCount: recipients.length, provider: sms.name });
}

crmRouter.get('/api/crm/campaigns', requireSalonManager, (req, res) => {
  res.json(db.prepare('SELECT * FROM crm_campaigns WHERE salon_id = ? ORDER BY created_at DESC LIMIT 50').all(req.salonId!));
});

// ---------------------------------------------------------------------------
// Client route: a client sees their own loyalty status at every salon.
// ---------------------------------------------------------------------------

crmRouter.get('/api/crm/my-loyalty', requireActor, (req, res) => {
  const me = req.actor!;
  const salons = db.prepare("SELECT id FROM users WHERE role = 'manager'").all() as any[];
  const result = [];
  for (const { id } of salons) {
    const ctx = loadSalonContext(id);
    if (!ctx.clients.has(me.id)) continue;
    const c = buildCustomerList(ctx).find(x => x.id === me.id)!;
    result.push({ salonId: id, salonName: ctx.salonName, points: c.points, tier: c.tier, totalVisits: c.totalVisits });
  }
  res.json(result);
});

/** Compact CRM snapshot used to ground the AI assistant for managers. */
export function getCrmSnapshot(salonId: string) {
  const ctx = loadSalonContext(salonId);
  const customers = buildCustomerList(ctx);
  const s = summarize(customers);
  return {
    salonName: ctx.salonName,
    totalCustomers: s.totalCustomers,
    activeCustomers: s.activeCustomers,
    repeatRatePercent: Math.round(s.repeatRate * 100),
    averageLifetimeValueToman: s.averageLifetimeValue,
    revenueAtRiskToman: s.revenueAtRisk,
    rebookingOverdue: s.rebookingOverdueCount,
    segments: Object.fromEntries(Object.entries(s.segments).map(([k, v]) => [SEGMENTS[k as Segment].label, v])),
  };
}
