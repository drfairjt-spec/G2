PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('client','artist','manager','service-staff')),
  phone TEXT NOT NULL UNIQUE,
  avatar TEXT,
  cover_image TEXT,
  title TEXT,
  city TEXT,
  bio TEXT,
  resume_text TEXT,
  skills_json TEXT,
  certifications_json TEXT,
  open_for_hiring INTEGER DEFAULT 0,
  accepting_requests INTEGER DEFAULT 1,
  salon_name TEXT,
  salon_location TEXT,
  salon_description TEXT,
  contract_type TEXT,
  contract_start_date TEXT,
  contract_end_date TEXT,
  contract_amount TEXT,
  contract_file_url TEXT,
  guarantee_type TEXT,
  guarantee_file_url TEXT,
  profile_json TEXT, -- every User field without a dedicated column (managerId, isVip, jobOpenings, ...)
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS portfolio_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  image_url TEXT NOT NULL,
  title TEXT,
  description TEXT
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewer_name TEXT NOT NULL,
  reviewer_avatar TEXT,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  booking_id TEXT,  -- set for reviews a client posted for one of their bookings
  reviewer_id TEXT
);

-- One row per AI assistant message, for the hourly cap (src/server/assistant.ts).
CREATE TABLE IF NOT EXISTS ai_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user ON ai_usage(user_id, created_at);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  image TEXT,
  tag TEXT,
  likes_count INTEGER DEFAULT 0,
  liked_by_json TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  parent_service_id TEXT REFERENCES services(id),
  name TEXT NOT NULL,
  duration_minutes INTEGER,
  price INTEGER
);

CREATE TABLE IF NOT EXISTS client_requests (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES users(id),
  target_id TEXT NOT NULL REFERENCES users(id),
  target_type TEXT,
  service_type TEXT,
  service_id TEXT REFERENCES services(id),
  preferred_date TEXT,
  preferred_time TEXT,
  note TEXT,
  status TEXT NOT NULL CHECK(status IN ('pending','accepted','declined','cancelled')),
  price INTEGER,
  cancellation_json TEXT,
  extra_json TEXT, -- denormalised display fields (targetName, clientName) for rows whose users are not synced yet
  reminder_sent_at INTEGER, -- appointment reminder SMS sent (src/server/reminders.ts)
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS hiring_offers (
  id TEXT PRIMARY KEY,
  manager_id TEXT NOT NULL REFERENCES users(id),
  artist_id TEXT NOT NULL REFERENCES users(id),
  salon_name TEXT,
  message TEXT,
  offer_amount TEXT,
  status TEXT NOT NULL CHECK(status IN ('pending','accepted','declined')),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS job_applications (
  id TEXT PRIMARY KEY,
  applicant_id TEXT NOT NULL REFERENCES users(id),
  salon_id TEXT NOT NULL REFERENCES users(id),
  message TEXT,
  status TEXT NOT NULL CHECK(status IN ('pending','accepted','declined')),
  extra_json TEXT, -- positionTitle, applicantPhone, resume summary and file
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS discounted_slots (
  id TEXT PRIMARY KEY,
  original_request_id TEXT REFERENCES client_requests(id),
  artist_id TEXT NOT NULL REFERENCES users(id),
  artist_name TEXT,
  salon_name TEXT,
  service_type TEXT,
  date TEXT,
  time TEXT,
  original_price INTEGER,
  discounted_price INTEGER,
  discount_percent INTEGER,
  app_commission_percent INTEGER,
  status TEXT NOT NULL CHECK(status IN ('available','claimed','expired')),
  claimed_by_client_id TEXT REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS discounts (
  id TEXT PRIMARY KEY,
  salon_id TEXT NOT NULL REFERENCES users(id),
  code TEXT,
  scope TEXT,
  target_client_id TEXT REFERENCES users(id),
  service_id TEXT REFERENCES services(id),
  percent_off INTEGER,
  amount_off INTEGER,
  valid_from TEXT,
  valid_to TEXT,
  created_by_staff_id TEXT REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  salon_id TEXT NOT NULL REFERENCES users(id),
  direction TEXT NOT NULL CHECK(direction IN ('income','cost')),
  category TEXT NOT NULL,
  amount INTEGER NOT NULL,
  date TEXT,
  description TEXT,
  receipt_url TEXT,
  related_staff_id TEXT REFERENCES users(id),
  related_request_id TEXT REFERENCES client_requests(id),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL REFERENCES users(id),
  start_date TEXT,
  end_date TEXT,
  requires_approval INTEGER,
  status TEXT NOT NULL CHECK(status IN ('pending','accepted','declined','logged')),
  note TEXT
);

CREATE TABLE IF NOT EXISTS colleague_messages (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL REFERENCES users(id),
  recipient_id TEXT NOT NULL REFERENCES users(id),
  subject TEXT,
  content TEXT NOT NULL,
  read_at TEXT,                -- set when the recipient opens or answers it
  created_at TEXT DEFAULT (datetime('now'))
);

-- A salon's training courses; salon_id is the manager's user id.
CREATE TABLE IF NOT EXISTS training_courses (
  id TEXT PRIMARY KEY,
  salon_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  is_online INTEGER NOT NULL DEFAULT 0,
  meet_url TEXT,
  enrolled_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed')),
  completed_at TEXT,
  manager_signature TEXT,
  graduated_json TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS message_replies (
  id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES colleague_messages(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id),
  content TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_transactions_staff ON transactions(related_staff_id);
CREATE INDEX IF NOT EXISTS idx_transactions_salon ON transactions(salon_id);
CREATE INDEX IF NOT EXISTS idx_requests_client ON client_requests(client_id);
CREATE INDEX IF NOT EXISTS idx_requests_target ON client_requests(target_id);
CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id);
CREATE INDEX IF NOT EXISTS idx_job_applications_salon ON job_applications(salon_id);
CREATE INDEX IF NOT EXISTS idx_job_applications_applicant ON job_applications(applicant_id);
CREATE INDEX IF NOT EXISTS idx_messages_sender ON colleague_messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_messages_recipient ON colleague_messages(recipient_id);
CREATE INDEX IF NOT EXISTS idx_replies_message ON message_replies(message_id);
CREATE INDEX IF NOT EXISTS idx_courses_salon ON training_courses(salon_id);

-- ---------------------------------------------------------------------------
-- CRM (customer relationship management) — every table is salon-scoped.
-- salon_id is the manager's user id (a salon is owned by exactly one manager).
-- It is always taken from the resolved actor on the server, never from input.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS crm_customer_profiles (
  salon_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tags_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  birthday TEXT,               -- Shamsi "MM/DD" or "YYYY/MM/DD"
  preferred_artist_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  marketing_consent INTEGER NOT NULL DEFAULT 0, -- opt-in required before any campaign SMS
  updated_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (salon_id, client_id)
);

CREATE TABLE IF NOT EXISTS crm_interactions (
  id TEXT PRIMARY KEY,
  salon_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK(type IN ('note','call','sms','visit','follow_up','campaign')),
  content TEXT NOT NULL,
  due_date TEXT,               -- Shamsi, only for follow_up
  completed_at TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS crm_loyalty_ledger (
  id TEXT PRIMARY KEY,
  salon_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  points INTEGER NOT NULL,     -- positive = bonus, negative = redemption
  reason TEXT NOT NULL,
  idempotency_key TEXT,        -- a retried request never double-credits (unique per salon)
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS crm_campaigns (
  id TEXT PRIMARY KEY,
  salon_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  segment TEXT NOT NULL,
  channel TEXT NOT NULL CHECK(channel IN ('sms','in_app')),
  message TEXT NOT NULL,
  recipient_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_crm_profiles_salon ON crm_customer_profiles(salon_id);
CREATE INDEX IF NOT EXISTS idx_crm_interactions_salon_client ON crm_interactions(salon_id, client_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_loyalty_idempotency ON crm_loyalty_ledger(salon_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_crm_loyalty_salon_client ON crm_loyalty_ledger(salon_id, client_id);
CREATE INDEX IF NOT EXISTS idx_crm_campaigns_salon ON crm_campaigns(salon_id);

-- ---------------------------------------------------------------------------
-- Authentication: phone OTP login + server-side sessions.
-- Codes and session tokens are stored only as hashes.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS otp_codes (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,          -- normalised "09xxxxxxxxx"
  code_hash TEXT NOT NULL,      -- HMAC-SHA256(phone:code)
  expires_at INTEGER NOT NULL,  -- epoch ms
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at INTEGER,
  ip TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,  -- SHA-256 of the cookie token
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,  -- epoch ms
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_codes(phone, created_at);
CREATE INDEX IF NOT EXISTS idx_otp_ip ON otp_codes(ip, created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- VIP subscription payments (Zarinpal). The server grants VIP only after
-- verifying the payment with the gateway; the client never sets isVip.
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  product TEXT NOT NULL,
  amount_rial INTEGER NOT NULL,
  authority TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  ref_id TEXT,
  sandbox INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  verified_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id);
