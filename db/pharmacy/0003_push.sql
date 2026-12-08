-- Web Push: اشتراک مرورگر هر کاربر، و اعلان‌هایی که قبلاً پوش شده‌اند (برای جلوگیری از ارسال دوباره)
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, uid TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS push_subs_uid ON push_subs(uid);
CREATE TABLE IF NOT EXISTS push_sent (id TEXT PRIMARY KEY, ts INTEGER NOT NULL);
