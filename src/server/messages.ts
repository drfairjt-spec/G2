import express from 'express';
import { randomUUID } from 'crypto';
import { db } from './db';
import { requireActor, resolveActor } from './auth';
import { HttpError } from './access';
import { getCurrentJalaliDateString } from '../utils/shamsi';

/**
 * Salon-to-salon messages between managers. They used to live only in the
 * sender's localStorage, so the other salon never received them.
 * Each message and its replies are visible only to its two salons.
 */

const str = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;

interface UserRow { id: string; name: string; role: string; salon_name: string | null }

function usersById(): Map<string, UserRow> {
  return new Map((db.prepare('SELECT id, name, role, salon_name FROM users').all() as UserRow[]).map(u => [u.id, u]));
}

function mapMessage(m: any, replies: any[], users: Map<string, UserRow>) {
  const sender = users.get(m.sender_id);
  const receiver = users.get(m.recipient_id);
  return {
    id: m.id,
    senderId: m.sender_id,
    senderName: sender?.name ?? 'مدیر سالن',
    senderSalonName: sender?.salon_name || 'سالن همکار',
    receiverId: m.recipient_id,
    receiverName: receiver?.name ?? 'مدیر سالن',
    receiverSalonName: receiver?.salon_name || 'سالن همکار',
    subject: m.subject || '',
    body: m.content,
    createdAt: m.created_at,
    isRead: Boolean(m.read_at),
    replies: replies.map(r => {
      const author = users.get(r.sender_id);
      return {
        id: r.id,
        senderId: r.sender_id,
        senderName: author?.name ?? 'مدیر سالن',
        senderSalonName: author?.salon_name || 'سالن همکار',
        body: r.content,
        createdAt: r.created_at,
      };
    }),
  };
}

/** The message, if the actor is one of its two parties. */
function messageForParty(id: string, actorId: string): any {
  const m = db.prepare('SELECT * FROM colleague_messages WHERE id = ?').get(id) as any;
  if (!m || (m.sender_id !== actorId && m.recipient_id !== actorId)) throw new HttpError(404, 'پیام پیدا نشد');
  return m;
}

function loadMessage(id: string) {
  const m = db.prepare('SELECT * FROM colleague_messages WHERE id = ?').get(id) as any;
  const replies = db.prepare('SELECT * FROM message_replies WHERE message_id = ? ORDER BY rowid').all(id) as any[];
  return mapMessage(m, replies, usersById());
}

export const messagesRouter = express.Router();

messagesRouter.get('/api/colleague-messages', (req, res) => {
  const actor = resolveActor(req);
  if (!actor) return res.json([]);
  const messages = db
    .prepare('SELECT * FROM colleague_messages WHERE sender_id = ? OR recipient_id = ? ORDER BY rowid DESC')
    .all(actor.id, actor.id) as any[];
  if (messages.length === 0) return res.json([]);
  const marks = messages.map(() => '?').join(',');
  const replies = db
    .prepare(`SELECT * FROM message_replies WHERE message_id IN (${marks}) ORDER BY rowid`)
    .all(...messages.map(m => m.id)) as any[];
  const byMessage = new Map<string, any[]>();
  for (const r of replies) {
    if (!byMessage.has(r.message_id)) byMessage.set(r.message_id, []);
    byMessage.get(r.message_id)!.push(r);
  }
  const users = usersById();
  res.json(messages.map(m => mapMessage(m, byMessage.get(m.id) || [], users)));
});

messagesRouter.post('/api/colleague-messages', requireActor, (req, res) => {
  const actor = req.actor!;
  if (actor.role !== 'manager') throw new HttpError(403, 'مکاتبات بین‌سالنی فقط برای مدیران سالن است');
  const b = req.body || {};
  const receiver = db.prepare('SELECT role FROM users WHERE id = ?').get(b.receiverId) as any;
  if (receiver?.role !== 'manager' || b.receiverId === actor.id) throw new HttpError(400, 'گیرنده باید مدیر سالن دیگری باشد');
  const subject = str(b.subject, 200);
  const body = str(b.body, 5000);
  if (!subject || !body) throw new HttpError(400, 'موضوع و متن پیام را وارد کنید');
  const id = randomUUID();
  db.prepare(`INSERT INTO colleague_messages (id, sender_id, recipient_id, subject, content, created_at)
              VALUES (?, ?, ?, ?, ?, ?)`).run(id, actor.id, b.receiverId, subject, body, getCurrentJalaliDateString());
  res.status(201).json(loadMessage(id));
});

messagesRouter.post('/api/colleague-messages/:id/replies', requireActor, (req, res) => {
  const actor = req.actor!;
  const m = messageForParty(req.params.id, actor.id);
  const body = str(req.body?.body, 5000);
  if (!body) throw new HttpError(400, 'متن پاسخ را وارد کنید');
  db.transaction(() => {
    db.prepare('INSERT INTO message_replies (id, message_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(randomUUID(), m.id, actor.id, body, getCurrentJalaliDateString());
    // Replying means the recipient has read it.
    if (actor.id === m.recipient_id) db.prepare("UPDATE colleague_messages SET read_at = COALESCE(read_at, datetime('now')) WHERE id = ?").run(m.id);
  })();
  res.status(201).json(loadMessage(m.id));
});

/** Only the recipient marks a message read. */
messagesRouter.post('/api/colleague-messages/:id/read', requireActor, (req, res) => {
  const actor = req.actor!;
  const m = messageForParty(req.params.id, actor.id);
  if (actor.id === m.recipient_id) {
    db.prepare("UPDATE colleague_messages SET read_at = COALESCE(read_at, datetime('now')) WHERE id = ?").run(m.id);
  }
  res.json({ ok: true });
});
