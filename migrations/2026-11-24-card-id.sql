-- One-time migration for databases created before credit cards existed. Run it BEFORE schema.sql.
-- (Fresh databases get this column from schema.sql and must NOT run this file.)
ALTER TABLE transactions ADD COLUMN card_id INTEGER REFERENCES cards(id);
CREATE INDEX IF NOT EXISTS transactions_card_date ON transactions(card_id, date);
