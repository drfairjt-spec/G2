import type express from 'express';
import { db } from './db';

/**
 * Resolves the user making the request.
 *
 * SECURITY GAP — READ BEFORE PRODUCTION: the app has no real authentication
 * yet (AuthPage accepts any password and keeps the session in localStorage),
 * so the only identity available is the `x-user-id` header the frontend sends.
 * Anyone can forge it. This function is deliberately the *single* place that
 * decides who the caller is: when a real login (OTP + signed session cookie or
 * JWT) is added, only this function has to change and every route that uses
 * it — including all CRM routes — becomes properly protected.
 */
export interface Actor {
  id: string;
  role: 'client' | 'artist' | 'manager' | 'service-staff';
  managerId?: string;
}

export function resolveActor(req: express.Request): Actor | null {
  const id = req.header('x-user-id');
  if (!id) return null;
  const row = db.prepare('SELECT id, role, profile_json FROM users WHERE id = ?').get(id) as any;
  if (!row) return null;
  let managerId: string | undefined;
  try {
    managerId = JSON.parse(row.profile_json || '{}').managerId;
  } catch {
    /* ignore malformed profile */
  }
  return { id: row.id, role: row.role, managerId };
}

/** The salon (tenant) id for an actor: a manager owns the salon with their own id. */
export function salonIdOf(actor: Actor): string | null {
  return actor.role === 'manager' ? actor.id : null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      actor?: Actor;
      salonId?: string;
    }
  }
}

/** Middleware: only salon managers; sets req.salonId from the actor, never from input. */
export function requireSalonManager(req: express.Request, res: express.Response, next: express.NextFunction) {
  const actor = resolveActor(req);
  if (!actor) return res.status(401).json({ error: 'ابتدا وارد حساب کاربری شوید' });
  const salonId = salonIdOf(actor);
  if (!salonId) return res.status(403).json({ error: 'این بخش فقط برای مدیران سالن است' });
  req.actor = actor;
  req.salonId = salonId;
  next();
}

export function requireActor(req: express.Request, res: express.Response, next: express.NextFunction) {
  const actor = resolveActor(req);
  if (!actor) return res.status(401).json({ error: 'ابتدا وارد حساب کاربری شوید' });
  req.actor = actor;
  next();
}
