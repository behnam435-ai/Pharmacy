-- تفکیک روش پرداخت فروش روزانه (تومان). برای ردیف‌های قدیمی/دستی خالی (NULL) می‌ماند.
ALTER TABLE daily_sales ADD COLUMN cash INTEGER;
ALTER TABLE daily_sales ADD COLUMN card_reader INTEGER;
ALTER TABLE daily_sales ADD COLUMN card_to_card INTEGER;
ALTER TABLE daily_sales ADD COLUMN other INTEGER;
ALTER TABLE daily_sales ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
