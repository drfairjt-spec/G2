import { db } from './db';
import { seedUsers, seedPosts, seedServices } from '../data';
import { randomUUID } from 'crypto';
import { saveUser } from './mappers';
import { gregorianToJalali, toEnglishDigits } from '../utils/shamsi';
import { syncBookingIncome } from './bookings';

/** Demo posts carry labels like "امروز، ۱۲:۳۰" or "۲ روز پیش"; store real timestamps instead. */
function demoTimestamp(label: string | undefined): string {
  const text = toEnglishDigits(label || '');
  const daysAgo = text.includes('دیروز') ? 1 : Number(text.match(/(\d+)\s*روز/)?.[1] ?? 0);
  const clock = text.match(/(\d{1,2}):(\d{2})/);
  const d = new Date(Date.now() - daysAgo * 86400000);
  if (clock) d.setHours(Number(clock[1]), Number(clock[2]), 0, 0);
  if (d.getTime() > Date.now()) d.setTime(Date.now() - 60000);
  return d.toISOString();
}

export function seedDatabase(force = false) {
  const userCount = (db.prepare('SELECT count(*) as c FROM users').get() as { c: number }).c;
  // Only the guest row means an earlier seed was cut off halfway (before the
  // seed ran in one transaction): treat it as empty.
  const interrupted = userCount === 1
    && (db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string } | undefined)?.id === 'guest';
  if (userCount > 0 && !force && !interrupted) {
    console.log('Database already has data. Skipping seed.');
    return;
  }

  console.log('Seeding SQLite database...');
  // One transaction: all or nothing. On a remote database (Turso) a seed that
  // is cut off would otherwise leave a half-filled database that later starts
  // take for seeded.
  db.transaction(() => seedRows(force || userCount > 0))();
  console.log('Successfully seeded database!');
}

function seedRows(clearFirst: boolean) {

  if (clearFirst) {
    // Children before parents (transactions and discounted slots reference
    // bookings), all or nothing.
    db.exec(`
      DELETE FROM crm_campaigns;
      DELETE FROM crm_loyalty_ledger;
      DELETE FROM crm_interactions;
      DELETE FROM crm_customer_profiles;
      DELETE FROM leave_requests;
      DELETE FROM comments;
      DELETE FROM posts;
      DELETE FROM reviews;
      DELETE FROM portfolio_items;
      DELETE FROM discounted_slots;
      DELETE FROM transactions;
      DELETE FROM hiring_offers;
      DELETE FROM job_applications;
      DELETE FROM training_courses;
      DELETE FROM message_replies;
      DELETE FROM colleague_messages;
      DELETE FROM client_requests;
      DELETE FROM services;
      DELETE FROM sessions;
      DELETE FROM users;
    `);
  }

  const insertUser = db.prepare(`
    INSERT OR REPLACE INTO users (
      id, name, role, phone, avatar, cover_image, title, city, bio, resume_text,
      skills_json, certifications_json, open_for_hiring, accepting_requests,
      salon_name, salon_location, salon_description, contract_type,
      contract_start_date, contract_end_date, contract_amount, contract_file_url,
      guarantee_type, guarantee_file_url
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    )
  `);

  // Insert guest user
  insertUser.run(
    'guest',
    'کاربر مهمان',
    'client',
    '09000000001',
    'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?q=80&w=150&auto=format&fit=crop',
    'https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?q=80&w=800&auto=format&fit=crop',
    'مهمان لجندین',
    'تهران',
    'در حال بررسی بازار کار زیبایی لجندین...',
    null,
    '[]',
    '[]',
    0,
    0,
    null, null, null, null, null, null, null, null, null, null
  );

  // saveUser keeps every User field (managerId, isVip, jobOpenings, ...) in
  // profile_json; the old column-only insert silently dropped them.
  seedUsers.forEach((u, i) => {
    saveUser({
      ...u,
      role: u.role || 'client',
      phone: u.phone || `0912000${String(1000 + i).slice(-4)}`,
    });
  });

  const insertService = db.prepare(`
    INSERT OR REPLACE INTO services (id, parent_service_id, name, duration_minutes, price)
    VALUES (?, ?, ?, ?, ?)
  `);

  for (const s of seedServices) {
    insertService.run(
      s.id,
      s.parentServiceId || null,
      s.name,
      s.durationMinutes || 0,
      s.price || 0
    );
  }

  const insertPost = db.prepare(`
    INSERT OR REPLACE INTO posts (id, author_id, content, image, tag, likes_count, liked_by_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertComment = db.prepare(`
    INSERT OR REPLACE INTO comments (id, post_id, author_id, content, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  for (const p of seedPosts) {
    insertPost.run(
      p.id,
      p.authorId,
      p.content,
      p.image || null,
      p.tag || null,
      p.likesCount || 0,
      JSON.stringify(p.likedBy || []),
      demoTimestamp(p.createdAt)
    );

    if (p.comments && Array.isArray(p.comments)) {
      for (const c of p.comments) {
        insertComment.run(
          c.id || randomUUID(),
          p.id,
          c.authorId || 'admin',
          c.content,
          demoTimestamp(c.createdAt)
        );
      }
    }
  }

  // Seed default hiring offer
  const insertOffer = db.prepare(`
    INSERT OR REPLACE INTO hiring_offers (id, manager_id, artist_id, salon_name, message, offer_amount, status)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertOffer.run(
    'offer-default-1',
    'm1',
    'a1',
    'خانه زیبایی لجند (شعب جردن و زعفرانیه)',
    'سلام نگار عزیز، رزومه و نمونه کارهای بالیاژ شما فوق‌العاده بود. ما در شعبه جردن به یک آرتیست ارشد رنگ مو نیاز داریم.',
    '۳۵,۰۰۰,۰۰۰ تومان حقوق ثابت + ۴۰٪ پورسانت',
    'pending'
  );

  // Seed default client request
  const insertReq = db.prepare(`
    INSERT OR REPLACE INTO client_requests (id, client_id, target_id, target_type, service_type, preferred_date, preferred_time, note, status, price, cancellation_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertReq.run(
    'req-1',
    'guest',
    'a1',
    'artist',
    'بالیاژ روسی طلایی',
    '1405/04/14',
    '11:30',
    'لطفاً برای موهای دکلره شده قبلی دقت فرمایید.',
    'pending',
    2500000,
    '[]'
  );

  seedCrmDemoHistory();
  seedCollaborationDemo();

  // Accepted demo bookings get their salon income, exactly as a live accept
  // would, so Finance and CRM report the same revenue.
  for (const { id } of db.prepare("SELECT id FROM client_requests WHERE status = 'accepted'").all() as { id: string }[]) {
    syncBookingIncome(id);
  }
}

/** A demo message between salons m2 and m1, and two training courses for salon m1. */
function seedCollaborationDemo() {
  db.prepare(`INSERT OR REPLACE INTO colleague_messages (id, sender_id, recipient_id, subject, content, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`).run(
    'msg-default-1', 'm2', 'm1',
    'امکان همکاری در تامین تجهیزات کاشت ناخن روسی',
    'سلام مریم عزیز، امیدوارم وقتت بخیر باشه. در رابطه با لاین ناخن جدیدت در زعفرانیه، ما یک پارت عمده دستگاه‌های وارداتی یووی و ابزار استریل آلمانی با قیمت بسیار مناسب وارد کردیم. خواستم بپرسم تمایل دارید نمونه کارها رو بفرستم خدمتتون؟',
    shamsiDaysAgo(3),
  );
  db.prepare(`INSERT OR REPLACE INTO message_replies (id, message_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)`).run(
    'reply-default-1', 'msg-default-1', 'm1',
    'سلام سارای عزیز، بله حتماً! خوشحال میشم کاتالوگ و قیمت‌ها رو واسم بفرستی.',
    shamsiDaysAgo(3),
  );
  const course = db.prepare(`INSERT OR REPLACE INTO training_courses (id, salon_id, title, description, is_online, meet_url, enrolled_json, status, created_at)
                             VALUES (?, 'm1', ?, ?, ?, ?, '["a1","a2"]', 'active', ?)`);
  course.run('course-1', 'تکنیک آمبره و بالیاژ پیشرفته ۱۴۰۵',
    'آموزش گام‌به‌گام جدیدترین تکنیک‌های دکلره، دسته‌بندی مو، پوش‌دادن و فید بی‌نظیر ریشه‌ها به همراه فرمول‌های کاربردی رنگ‌ساژ سالن.',
    1, 'https://meet.google.com/abc-defg-hij', shamsiDaysAgo(20));
  course.run('course-2', 'کارگاه تخصصی کاشت ناخن ژورنالی (حضوری)',
    'آموزش صفر تا صد صدف‌سازی، فرم‌دهی مِـندِرِل و ژل‌ سیستم‌های پیشرفته برای آرتیست‌های ناخن لاین تخصصی.',
    0, null, shamsiDaysAgo(15));
}

/** Shamsi "YYYY/MM/DD" for N days ago (zero-padded so string compare == date compare). */
function shamsiDaysAgo(days: number): string {
  const d = new Date(Date.now() - days * 86400000);
  const [y, m, dd] = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  return `${y}/${String(m).padStart(2, '0')}/${String(dd).padStart(2, '0')}`;
}

/**
 * Demo visit history for salon m1 (artists a1, a2) so the CRM dashboard has
 * realistic segments out of the box: a champion, a loyal regular, a new
 * client and an at-risk client.
 */
function seedCrmDemoHistory() {
  const insert = db.prepare(`
    INSERT OR REPLACE INTO client_requests
      (id, client_id, target_id, target_type, service_type, service_id, preferred_date, preferred_time, note, status, price, cancellation_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, '11:00', '', ?, ?, NULL)
  `);
  const history: [string, string, string, string, number, string, number][] = [
    // client, target, service name, service id, price, status, days ago
    ['c1', 'a1', 'بالیاژ روسی طلایی', 's1', 2500000, 'accepted', 6],
    ['c1', 'a1', 'کراتین و احیای مو', 's2', 1800000, 'accepted', 35],
    ['c1', 'a2', 'پاکسازی پوست و هیدرودرمی', 's8', 1200000, 'accepted', 70],
    ['c1', 'a1', 'بالیاژ روسی طلایی', 's1', 2500000, 'accepted', 110],
    ['c1', 'm1', 'میکاپ تخصصی عروس', 's6', 5000000, 'accepted', 150],
    ['c2', 'a2', 'پاکسازی پوست و هیدرودرمی', 's8', 1200000, 'accepted', 20],
    ['c2', 'a2', 'پاکسازی پوست و هیدرودرمی', 's8', 1200000, 'accepted', 55],
    ['c2', 'a2', 'پاکسازی پوست و هیدرودرمی', 's8', 1200000, 'accepted', 95],
    ['c3', 'a1', 'کراتین و احیای مو', 's2', 1800000, 'accepted', 4],
    ['c4', 'a1', 'بالیاژ روسی طلایی', 's1', 2500000, 'accepted', 130],
    ['c4', 'a2', 'پاکسازی پوست و هیدرودرمی', 's8', 1200000, 'accepted', 175],
    ['c4', 'm1', 'کانتورینگ و فیس‌لیفت', 's7', 1500000, 'accepted', 210],
    ['c3', 'a1', 'کراتین و احیای مو', 's2', 1800000, 'cancelled', 12],
  ];
  history.forEach(([client, target, name, serviceId, price, status, daysAgo], i) => {
    insert.run(`crm-demo-${i + 1}`, client, target, target === 'm1' ? 'salon' : 'artist', name, serviceId, shamsiDaysAgo(daysAgo), status, price);
  });
}
