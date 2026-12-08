-- آخرین زمان فعالیت هر کاربر (برای نشان سبز آنلاین در داشبورد مدیر)
CREATE TABLE IF NOT EXISTS presence (uid TEXT PRIMARY KEY, ts INTEGER NOT NULL);
