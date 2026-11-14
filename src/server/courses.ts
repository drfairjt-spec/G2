import express from 'express';
import { randomUUID } from 'crypto';
import { db } from './db';
import { requireActor, resolveActor } from './auth';
import { HttpError, staffIdsOf } from './access';
import { loadUser, saveUser, safeJson } from './mappers';
import { getCurrentJalaliDateString } from '../utils/shamsi';

/**
 * A salon's training courses (academy). They used to live only in the
 * manager's localStorage: lost on another device, invisible to staff, and the
 * certificates issued on completion were partly dropped by the server.
 * A course belongs to one salon (salon_id = manager id); only its manager
 * changes it, and only that salon's staff can be enrolled.
 */

const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

const ids = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : [];

function mapCourse(c: any, names: Map<string, string>, salonName: string) {
  return {
    id: c.id,
    title: c.title,
    description: c.description || '',
    instructorId: c.salon_id,
    instructorName: names.get(c.salon_id) ?? 'مدیر سالن',
    salonName,
    isOnline: Boolean(c.is_online),
    googleMeetUrl: c.meet_url || undefined,
    enrolledArtistIds: safeJson<string[]>(c.enrolled_json, []),
    status: c.status,
    createdAt: c.created_at,
    completedAt: c.completed_at || undefined,
    managerSignature: c.manager_signature || undefined,
    graduatedArtistIds: c.graduated_json ? safeJson<string[]>(c.graduated_json, []) : undefined,
  };
}

function coursesOf(salonId: string, onlyFor?: string) {
  const rows = db.prepare('SELECT * FROM training_courses WHERE salon_id = ? ORDER BY rowid DESC').all(salonId) as any[];
  const names = new Map((db.prepare('SELECT id, name FROM users').all() as any[]).map(r => [r.id, r.name]));
  const salon = db.prepare('SELECT name, salon_name FROM users WHERE id = ?').get(salonId) as any;
  const courses = rows.map(c => mapCourse(c, names, salon?.salon_name || salon?.name || ''));
  return onlyFor ? courses.filter(c => c.enrolledArtistIds.includes(onlyFor)) : courses;
}

function ownCourse(id: string, managerId: string): any {
  const c = db.prepare('SELECT * FROM training_courses WHERE id = ?').get(id) as any;
  if (!c || c.salon_id !== managerId) throw new HttpError(404, 'دوره آموزشی پیدا نشد');
  return c;
}

export const coursesRouter = express.Router();

/** A manager sees their salon's courses; staff see the courses they are enrolled in. */
coursesRouter.get('/api/training-courses', (req, res) => {
  const actor = resolveActor(req);
  if (!actor) return res.json([]);
  if (actor.role === 'manager') return res.json(coursesOf(actor.id));
  if (actor.managerId) return res.json(coursesOf(actor.managerId, actor.id));
  res.json([]);
});

coursesRouter.post('/api/training-courses', requireActor, (req, res) => {
  const actor = req.actor!;
  if (actor.role !== 'manager') throw new HttpError(403, 'تعریف دوره آموزشی فقط برای مدیر سالن است');
  const b = req.body || {};
  const title = str(b.title, 200);
  if (!title) throw new HttpError(400, 'عنوان دوره را وارد کنید');
  const isOnline = b.isOnline === true;
  const meetUrl = isOnline ? str(b.googleMeetUrl, 300) : undefined;
  if (isOnline && !(meetUrl && meetUrl.startsWith('https://'))) throw new HttpError(400, 'لینک کلاس آنلاین باید با https:// شروع شود');
  const staff = new Set(staffIdsOf(actor.id));
  const enrolled = ids(b.enrolledArtistIds);
  if (enrolled.some(id => !staff.has(id))) throw new HttpError(400, 'فقط پرسنل همین سالن را می‌توان در دوره ثبت‌نام کرد');
  const id = randomUUID();
  db.prepare(`INSERT INTO training_courses (id, salon_id, title, description, is_online, meet_url, enrolled_json, status, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`)
    .run(id, actor.id, title, str(b.description, 4000) ?? null, isOnline ? 1 : 0, meetUrl ?? null, JSON.stringify(enrolled), getCurrentJalaliDateString());
  res.status(201).json(coursesOf(actor.id).find(c => c.id === id));
});

/**
 * Ends a course and issues an approved certificate to each graduate (still
 * staff of this salon and enrolled), in one transaction.
 */
coursesRouter.post('/api/training-courses/:id/complete', requireActor, (req, res) => {
  const actor = req.actor!;
  if (actor.role !== 'manager') throw new HttpError(403, 'این کار فقط از مدیر سالن ساخته است');
  const signature = str(req.body?.signature, 500);
  if (!signature) throw new HttpError(400, 'متن امضای مدیریت را وارد کنید');
  const graduates = ids(req.body?.artistIds);
  if (graduates.length === 0) throw new HttpError(400, 'حداقل یک هنرجو را جهت صدور مدرک انتخاب کنید');
  const today = getCurrentJalaliDateString();

  db.transaction(() => {
    const course = ownCourse(req.params.id, actor.id);
    if (course.status !== 'active') throw new HttpError(409, 'این دوره قبلاً به پایان رسیده است');
    const enrolled = new Set(safeJson<string[]>(course.enrolled_json, []));
    const staff = new Set(staffIdsOf(actor.id));
    if (graduates.some(id => !enrolled.has(id) || !staff.has(id))) {
      throw new HttpError(400, 'فقط هنرجویان ثبت‌نام‌شده‌ای که هنوز عضو سالن هستند مدرک می‌گیرند');
    }
    db.prepare(`UPDATE training_courses SET status = 'completed', completed_at = ?, manager_signature = ?, graduated_json = ? WHERE id = ?`)
      .run(today, signature, JSON.stringify(graduates), course.id);
    const title = `گواهی‌نامه دوره تخصصی: ${course.title}`;
    for (const userId of graduates) {
      const u = loadUser(userId) as any;
      const certs = Array.isArray(u.uploadedCertificates) ? u.uploadedCertificates : [];
      const textCerts: string[] = Array.isArray(u.certifications) ? u.certifications : [];
      saveUser({
        ...u,
        uploadedCertificates: [...certs, {
          id: `cert-${course.id}-${userId}`,
          title,
          documentUrl: 'https://images.unsplash.com/photo-1589330694653-ded6df03f754?auto=format&fit=crop&w=800&q=80',
          status: 'approved',
          uploadedAt: today,
          issuerSignature: signature,
        }],
        certifications: textCerts.includes(title) ? textCerts : [...textCerts, title],
        isVerified: true,
      });
    }
  })();
  res.json(coursesOf(actor.id).find(c => c.id === req.params.id));
});
