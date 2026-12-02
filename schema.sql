-- Phase 1: login only (users, passkeys, sessions, one-time challenges).

CREATE TABLE IF NOT EXISTS users (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  email            TEXT    NOT NULL UNIQUE,
  name             TEXT    NOT NULL,
  webauthn_user_id TEXT    NOT NULL UNIQUE,  -- random id given to the passkey, not the email
  created_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS credentials (
  id           TEXT    PRIMARY KEY,           -- passkey credential id (base64url)
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key   TEXT    NOT NULL,              -- base64url
  counter      INTEGER NOT NULL DEFAULT 0,
  transports   TEXT,                          -- JSON array
  device_type  TEXT,
  backed_up    INTEGER NOT NULL DEFAULT 0,
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX IF NOT EXISTS credentials_user ON credentials(user_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,             -- SHA-256 of the cookie value; the raw token is never stored
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS challenges (
  id         TEXT    PRIMARY KEY,
  challenge  TEXT    NOT NULL,
  purpose    TEXT    NOT NULL,                -- 'register' or 'login'
  user_id    INTEGER,
  expires_at INTEGER NOT NULL
);

-- Phase 2: bookkeeping. Every statement is safe to run again on an existing database.

CREATE TABLE IF NOT EXISTS categories (
  id         INTEGER PRIMARY KEY,
  type       TEXT    NOT NULL CHECK (type IN ('expense', 'income')),
  name       TEXT    NOT NULL,
  icon       TEXT    NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  archived   INTEGER NOT NULL DEFAULT 0,
  daily      INTEGER NOT NULL DEFAULT 0      -- 1 = counts toward the daily budget (日常分類)
);

INSERT OR IGNORE INTO categories (id, type, name, icon, sort_order, daily) VALUES
  (1, 'expense', '餐飲', '🍜', 1, 1),
  (2, 'expense', '交通', '🚌', 2, 1),
  (3, 'expense', '購物', '🛍️', 3, 1),
  (4, 'expense', '居家', '🏠', 4, 0),
  (5, 'expense', '娛樂', '🎮', 5, 1),
  (6, 'expense', '醫療', '💊', 6, 0),
  (7, 'expense', '學習', '📚', 7, 0),
  (8, 'expense', '人情', '🎁', 8, 0),
  (9, 'expense', '其他', '📦', 9, 1),
  (10, 'expense', '寵物', '🐾', 10, 1),
  (11, 'expense', '信用卡', '💳', 11, 0),  -- card spending recorded as its own item (must be paid by card)
  (12, 'expense', '房租', '🔑', 12, 0),    -- rent: counted in totals but never in the monthly or daily budget
  (101, 'income', '薪水', '💰', 1, 0),
  (102, 'income', '獎金', '🎉', 2, 0),
  (103, 'income', '投資', '📈', 3, 0),
  (104, 'income', '其他', '💵', 4, 0);

CREATE TABLE IF NOT EXISTS transactions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type        TEXT    NOT NULL CHECK (type IN ('expense', 'income')),
  amount      INTEGER NOT NULL CHECK (amount > 0),   -- whole TWD
  category_id INTEGER NOT NULL REFERENCES categories(id),
  date        TEXT    NOT NULL,                      -- YYYY-MM-DD, the user's local date
  note        TEXT    NOT NULL DEFAULT '',
  shared      INTEGER NOT NULL DEFAULT 0,            -- 1 = household expense (filter only, no splitting)
  card_id     INTEGER REFERENCES cards(id),          -- credit card used; NULL = cash/other (added later, see migrations/)
  meal        TEXT,                                  -- 餐飲 only: breakfast | lunch | dinner | supper | drink
  unnecessary INTEGER NOT NULL DEFAULT 0,            -- 非必要支出; either person may set it
  recurring_id INTEGER,                              -- set when recorded from 固定支出 (excluded from the daily budget)
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS transactions_date ON transactions(date);
CREATE INDEX IF NOT EXISTS transactions_user_date ON transactions(user_id, date);

-- Phase 3: budgets. Set once and reused every month until changed.
-- category_id 0 = the person's monthly total budget; otherwise an expense category.
CREATE TABLE IF NOT EXISTS budgets (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL DEFAULT 0,
  amount      INTEGER NOT NULL CHECK (amount > 0),
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, category_id)
);

-- Phase 4: shopping list, to-dos, message board. Shared by both people.

CREATE TABLE IF NOT EXISTS shopping_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  text       TEXT    NOT NULL,
  note       TEXT    NOT NULL DEFAULT '',
  added_by   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  done       INTEGER NOT NULL DEFAULT 0,
  done_at    INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS todos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  text        TEXT    NOT NULL,
  assignee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  due_date    TEXT    NOT NULL,                 -- YYYY-MM-DD
  done        INTEGER NOT NULL DEFAULT 0,
  done_at     INTEGER,
  created_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT    NOT NULL CHECK (kind IN ('text', 'sticker')),
  body       TEXT    NOT NULL,                  -- the text, or a sticker key
  created_at INTEGER NOT NULL
);

-- The newest message id each person has seen, for the unread red dot.
CREATE TABLE IF NOT EXISTS message_reads (
  user_id      INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_read_id INTEGER NOT NULL DEFAULT 0
);

-- Notifications: one row per phone that turned notifications on, plus each person's on/off choices.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint   TEXT    NOT NULL UNIQUE,
  p256dh     TEXT    NOT NULL,
  auth       TEXT    NOT NULL,
  user_agent TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS push_prefs (
  user_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  messages INTEGER NOT NULL DEFAULT 1,
  todos    INTEGER NOT NULL DEFAULT 1,
  shopping INTEGER NOT NULL DEFAULT 1,
  daily_over INTEGER NOT NULL DEFAULT 1,      -- partner went over their daily budget
  unnecessary INTEGER NOT NULL DEFAULT 1      -- partner marked my record 非必要
);

-- Recurring expenses (rent, subscriptions). On the due day the owner is asked
-- "本月房租要記嗎？" when they open the app; nothing is recorded without a tap.
CREATE TABLE IF NOT EXISTS recurring (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name            TEXT    NOT NULL,
  amount          INTEGER NOT NULL CHECK (amount > 0),
  category_id     INTEGER NOT NULL REFERENCES categories(id),
  day_of_month    INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31), -- past the month's end = last day
  shared          INTEGER NOT NULL DEFAULT 0,
  active          INTEGER NOT NULL DEFAULT 1,
  last_done_month TEXT,                                                   -- YYYY-MM recorded or skipped
  created_at      INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS recurring_user ON recurring(user_id);

-- Credit cards. Each person owns their cards; the other person can see but not change them.
-- No card numbers are stored: only a nickname and optionally the last four digits.
CREATE TABLE IF NOT EXISTS cards (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT    NOT NULL,
  last4         TEXT    NOT NULL DEFAULT '',
  color         TEXT    NOT NULL DEFAULT 'brown',
  statement_day INTEGER CHECK (statement_day BETWEEN 1 AND 31),  -- 結帳日; NULL = calendar month
  due_day       INTEGER CHECK (due_day BETWEEN 1 AND 31),        -- 繳款日 (display only)
  budget        INTEGER CHECK (budget > 0),                     -- per billing cycle; NULL = none
  archived      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS cards_user ON cards(user_id);

-- Bills marked as paid (paying the bill is not an expense: the purchases already were).
CREATE TABLE IF NOT EXISTS card_paid (
  card_id   INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  cycle_end TEXT    NOT NULL,            -- YYYY-MM-DD, last day of the billed cycle
  paid_at   INTEGER NOT NULL,
  PRIMARY KEY (card_id, cycle_end)
);

CREATE INDEX IF NOT EXISTS transactions_card_date ON transactions(card_id, date);

-- Daily budget: the overspend alert goes to the other person at most once per person per day.
CREATE TABLE IF NOT EXISTS daily_alerts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date    TEXT    NOT NULL,
  PRIMARY KEY (user_id, date)
);
CREATE INDEX IF NOT EXISTS transactions_unnecessary ON transactions(unnecessary, date);
