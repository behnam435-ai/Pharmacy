-- ثبت تلاش‌های ناموفق ورود برای محدودکردن حدس رمز
CREATE TABLE IF NOT EXISTS login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ip TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_at ON login_attempts (at);
