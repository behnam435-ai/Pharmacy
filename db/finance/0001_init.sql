-- پایگاه داده: مبالغ همه عدد صحیح به تومان؛ تاریخ‌ها متن میلادی YYYY-MM-DD
CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO accounts (id, name, is_default) VALUES (1, 'حساب اصلی', 1);

CREATE TABLE IF NOT EXISTS checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL DEFAULT 1,
  payee TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  due_date TEXT NOT NULL,
  check_number TEXT,
  bank TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'registered' CHECK (status IN ('registered','paid','cancelled')),
  paid_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checks_due ON checks (due_date);
CREATE INDEX IF NOT EXISTS idx_checks_status ON checks (status);

CREATE TABLE IF NOT EXISTS daily_sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  actual_sales INTEGER NOT NULL CHECK (actual_sales >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS monthly_limits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
  limit_amount INTEGER NOT NULL CHECK (limit_amount >= 0),
  UNIQUE (year, month)
);

CREATE TABLE IF NOT EXISTS balance_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL DEFAULT 1,
  balance INTEGER NOT NULL,
  balance_date TEXT NOT NULL,
  entered_hour REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS holidays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'official' CHECK (kind IN ('official','pharmacy')),
  is_working_day INTEGER NOT NULL DEFAULT 0,
  sales_factor INTEGER,
  source TEXT NOT NULL DEFAULT 'manual'
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
