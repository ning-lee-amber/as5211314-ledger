-- One-time migration for databases created before the daily budget. Run it BEFORE schema.sql.
-- (Fresh databases get these columns from schema.sql and must NOT run this file.)

-- Which expense categories count toward the daily budget (日常分類).
ALTER TABLE categories ADD COLUMN daily INTEGER NOT NULL DEFAULT 0;
UPDATE categories SET daily = 1 WHERE id IN (1, 2, 3, 5, 9);

-- 餐別 for 餐飲 records, the shared 非必要 flag, and which records came from 固定支出.
ALTER TABLE transactions ADD COLUMN meal TEXT;
ALTER TABLE transactions ADD COLUMN unnecessary INTEGER NOT NULL DEFAULT 0;
ALTER TABLE transactions ADD COLUMN recurring_id INTEGER;

-- New notification choices.
ALTER TABLE push_prefs ADD COLUMN daily_over INTEGER NOT NULL DEFAULT 1;
ALTER TABLE push_prefs ADD COLUMN unnecessary INTEGER NOT NULL DEFAULT 1;
