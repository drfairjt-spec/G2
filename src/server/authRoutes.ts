import express from 'express';
import { randomUUID } from 'crypto';
import { db } from './db';
import {
  AuthError,
  checkOtp,
  isOtpDevMode,
  clearSessionCookie,
  createSession,
  destroySession,
  readSessionToken,
  requestOtp,
  resolveActor,
  setSessionCookie,
} from './auth';
import { loadUser, saveUser } from './mappers';

export const authRouter = express.Router();

const CITIES = ['تهران', 'اصفهان', 'شیراز', 'مشهد', 'تبریز', 'کرج', 'رشت', 'اهواز', 'قم', 'کرمان'];
const ARTIST_CATEGORIES = ['رنگ مو', 'ناخن', 'میکاپ', 'پوست', 'مژه'];
const AVATARS = [
  'https://images.unsplash.com/photo-1544005313-94ddf0286df2?q=80&w=150&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?q=80&w=150&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1580489944761-15a19d654956?q=80&w=150&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1494790108377-be9c29b29330?q=80&w=150&auto=format&fit=crop',
  'https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?q=80&w=150&auto=format&fit=crop',
];

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Builds a new user from the registration form. The server decides the id,
 * the verified phone and every privileged field (VIP, salon membership...),
 * so a client can never register itself into someone else's salon.
 */
function buildNewUser(phone: string, input: any) {
  const name = str(input?.name, 100);
  const role = input?.role;
  if (name.length < 2) throw new AuthError(400, 'نام و نام خانوادگی را وارد کنید');
  if (!['client', 'artist', 'manager'].includes(role)) throw new AuthError(400, 'نوع کاربری نامعتبر است');
  const city = CITIES.includes(input?.city) ? input.city : 'تهران';

  const base = {
    id: `user-${randomUUID()}`,
    name,
    role,
    phone,
    city,
    avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)],
    coverImage: 'https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?q=80&w=800&auto=format&fit=crop',
    portfolio: [],
    reviews: [],
    acceptingRequests: true,
    openForHiring: role !== 'client',
  };

  if (role === 'manager') {
    const salonName = str(input?.salonName, 120);
    if (!salonName) throw new AuthError(400, 'لطفاً نام سالن زیبایی خود را وارد نمایید');
    return {
      ...base,
      title: `مدیریت سالن ${salonName}`,
      bio: `مدیر و کارآفرین سالن زیبایی ${salonName} در شهر ${city}. آماده همکاری با آرتیست‌های خلاق و برتر کشور.`,
      salonName,
      salonLocation: str(input?.salonLocation, 200) || city,
      salonDescription: `مجموعه زیبایی تخصصی مدیریت شده توسط ${name}`,
      skills: [],
      certifications: [],
    };
  }
  if (role === 'artist') {
    const category = ARTIST_CATEGORIES.includes(input?.artistCategory) ? input.artistCategory : 'رنگ مو';
    return {
      ...base,
      title: str(input?.artistTitle, 100) || 'آرتیست تخصصی زیبایی',
      bio: `متخصص حرفه‌ای لاین ${category} در شهر ${city}. علاقه مند به همکاری با بهترین سالن‌های آرایشی و ارائه خدمات نوین.`,
      skills: [{ name: str(input?.artistSkillName, 100) || `تخصص لاین ${category}`, category }],
      certifications: [`مدرک معتبر فنی و حرفه ای لاین ${category}`],
      rating: 5.0,
    };
  }
  return {
    ...base,
    title: 'مشتری عادی لجندین',
    bio: `مراجع گران‌قدر علاقه مند به دریافت خدمات زیبایی باکیفیت و باپرستیژ در شهر ${city}.`,
    skills: [],
    certifications: [],
  };
}

function clientIp(req: express.Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function sendAuthError(res: express.Response, err: unknown) {
  if (err instanceof AuthError) return res.status(err.status).json({ error: err.message, ...err.extra });
  throw err;
}

authRouter.post('/api/auth/request-otp', (req, res, next) => {
  requestOtp(req.body?.phone, clientIp(req))
    .then(result => res.json(result))
    .catch(err => {
      try {
        sendAuthError(res, err);
      } catch (e) {
        next(e);
      }
    });
});

authRouter.post('/api/auth/verify-otp', (req, res) => {
  try {
    const { phone, consume } = checkOtp(req.body?.phone, req.body?.code);
    const existing = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone) as { id: string } | undefined;

    let userId: string;
    let isNew = false;
    if (existing) {
      userId = existing.id;
    } else {
      if (!req.body?.profile) {
        // Code is correct but the number is new: ask for the registration form
        // without consuming the code, so the user can submit it right away.
        return res.status(409).json({ error: 'این شماره هنوز ثبت‌نام نشده است', needsRegistration: true });
      }
      const user = buildNewUser(phone, req.body.profile);
      saveUser(user);
      userId = user.id;
      isNew = true;
    }

    consume();
    const token = createSession(userId);
    setSessionCookie(res, token);
    res.json({ user: loadUser(userId), isNew });
  } catch (err) {
    sendAuthError(res, err);
  }
});

authRouter.post('/api/auth/logout', (req, res) => {
  destroySession(readSessionToken(req));
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get('/api/auth/me', (req, res) => {
  const actor = resolveActor(req);
  if (!actor) return res.status(401).json({ error: 'وارد نشده‌اید' });
  res.json({ user: loadUser(actor.id) });
});

/** Lets the login page know whether demo shortcuts are available. */
authRouter.get('/api/auth/config', (_req, res) => {
  res.json({ devMode: isOtpDevMode() });
});
