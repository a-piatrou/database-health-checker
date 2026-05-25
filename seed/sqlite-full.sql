-- =============================================================================
-- dbtest FULL seed data for SQLite
-- 20-table e-commerce schema with realistic volumes and INTENTIONAL issues.
--
-- Run with:  sqlite3 test.db < seed/sqlite-full.sql
--
-- Embedded issues for health-check testing:
--
--  1. NOT-NULL candidates (nullable column with zero NULLs):
--     - users.phone          (nullable, but every row has a value)
--     - products.sku         (nullable, but every row has a value)
--     - orders.status        (nullable, but every row has a value)
--
--  2. Nullable columns that DO contain NULLs (should NOT be flagged):
--     - users.bio            (~14 % NULLs)
--     - products.description (~20 % NULLs)
--     - reviews.comment      (~25 % NULLs)
--
--  3. Missing FK indexes (index-coverage should flag):
--     - orders.shipping_address_id  (FK, NO index)
--     - notifications.user_id       (FK, NO index)
--     - audit_log.user_id           (NO FK, NO index — orphan risk)
--
--  4. FK / orphan-row violations:
--     - audit_log rows reference user_id values that do not exist in users
--     - Inserted with PRAGMA foreign_keys = OFF
--
--  5. Table with NO indexes beyond PK:
--     - settings (only has INTEGER PRIMARY KEY)
--
--  6. Large unindexed table:
--     - audit_log (5 000 rows, no index on user_id, no FK)
--     - notifications (3 000 rows, FK on user_id but no index)
-- =============================================================================

PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- =============================================================================
-- SCHEMA
-- =============================================================================

-- 1. users (500 rows)
CREATE TABLE users (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT    UNIQUE NOT NULL,
  name       TEXT    NOT NULL,
  phone      TEXT,                          -- nullable, but zero NULLs (NOT-NULL candidate)
  bio        TEXT,                          -- nullable, some NULLs
  status     TEXT    NOT NULL DEFAULT 'active',
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_users_email  ON users(email);
CREATE INDEX idx_users_status ON users(status);

-- 2. addresses (400 rows)
CREATE TABLE addresses (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  label       TEXT    NOT NULL DEFAULT 'home',
  line1       TEXT    NOT NULL,
  line2       TEXT,
  city        TEXT    NOT NULL,
  state       TEXT    NOT NULL,
  postal_code TEXT    NOT NULL,
  country     TEXT    NOT NULL DEFAULT 'US',
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_addresses_user_id ON addresses(user_id);

-- 3. categories (20 rows, self-referencing parent_id)
CREATE TABLE categories (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT    NOT NULL,
  parent_id INTEGER REFERENCES categories(id),
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_categories_parent_id ON categories(parent_id);

-- 4. tags (50 rows)
CREATE TABLE tags (
  id   INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT    UNIQUE NOT NULL
);

-- 5. products (200 rows)
CREATE TABLE products (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  sku         TEXT,                          -- nullable, but zero NULLs (NOT-NULL candidate)
  category_id INTEGER NOT NULL REFERENCES categories(id),
  price       REAL    NOT NULL,
  description TEXT,                          -- nullable, some NULLs
  status      TEXT    NOT NULL DEFAULT 'active',
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_products_category_id ON products(category_id);
CREATE INDEX idx_products_sku         ON products(sku);
CREATE INDEX idx_products_status      ON products(status);

-- 6. product_images (600 rows)
CREATE TABLE product_images (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  url        TEXT    NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_product_images_product_id ON product_images(product_id);

-- 7. product_tags (800 rows, composite PK)
CREATE TABLE product_tags (
  product_id INTEGER NOT NULL REFERENCES products(id),
  tag_id     INTEGER NOT NULL REFERENCES tags(id),
  PRIMARY KEY (product_id, tag_id)
);
CREATE INDEX idx_product_tags_tag_id ON product_tags(tag_id);

-- 8. orders (2000 rows)
CREATE TABLE orders (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id             INTEGER NOT NULL REFERENCES users(id),
  shipping_address_id INTEGER REFERENCES addresses(id),  -- FK but NO INDEX (intentional)
  status              TEXT,                                -- nullable, but zero NULLs (NOT-NULL candidate)
  total_amount        REAL    NOT NULL DEFAULT 0,
  notes               TEXT,
  created_at          TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at          TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_orders_user_id    ON orders(user_id);
CREATE INDEX idx_orders_status     ON orders(status);
CREATE INDEX idx_orders_created_at ON orders(created_at);
-- Intentionally NO index on orders.shipping_address_id

-- 9. order_items (5000 rows)
CREATE TABLE order_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity   INTEGER NOT NULL DEFAULT 1,
  unit_price REAL    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_order_items_order_id   ON order_items(order_id);
CREATE INDEX idx_order_items_product_id ON order_items(product_id);

-- 10. payments (1800 rows)
CREATE TABLE payments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id       INTEGER NOT NULL REFERENCES orders(id),
  amount         REAL    NOT NULL,
  method         TEXT    NOT NULL DEFAULT 'credit_card',
  status         TEXT    NOT NULL DEFAULT 'completed',
  transaction_id TEXT,
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_payments_order_id ON payments(order_id);
CREATE INDEX idx_payments_status   ON payments(status);

-- 11. shipments (1500 rows)
CREATE TABLE shipments (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id        INTEGER NOT NULL REFERENCES orders(id),
  carrier         TEXT    NOT NULL DEFAULT 'USPS',
  tracking_number TEXT,
  status          TEXT    NOT NULL DEFAULT 'in_transit',
  shipped_at      TEXT,
  delivered_at    TEXT,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_shipments_order_id ON shipments(order_id);
CREATE INDEX idx_shipments_status   ON shipments(status);

-- 12. refunds (200 rows)
CREATE TABLE refunds (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  amount     REAL    NOT NULL,
  reason     TEXT,
  status     TEXT    NOT NULL DEFAULT 'processed',
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_refunds_payment_id ON refunds(payment_id);

-- 13. reviews (800 rows)
CREATE TABLE reviews (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    TEXT,                          -- nullable, some NULLs
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_reviews_user_id    ON reviews(user_id);
CREATE INDEX idx_reviews_product_id ON reviews(product_id);

-- 14. review_votes (2000 rows)
CREATE TABLE review_votes (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id INTEGER NOT NULL REFERENCES reviews(id),
  user_id   INTEGER NOT NULL REFERENCES users(id),
  vote      INTEGER NOT NULL CHECK (vote IN (-1, 1)),
  created_at TEXT   NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_review_votes_review_id ON review_votes(review_id);
CREATE INDEX idx_review_votes_user_id   ON review_votes(user_id);

-- 15. wishlists (300 rows)
CREATE TABLE wishlists (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  name       TEXT    NOT NULL DEFAULT 'My Wishlist',
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_wishlists_user_id ON wishlists(user_id);

-- 16. wishlist_items (1000 rows)
CREATE TABLE wishlist_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  wishlist_id INTEGER NOT NULL REFERENCES wishlists(id),
  product_id  INTEGER NOT NULL REFERENCES products(id),
  added_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_wishlist_items_wishlist_id ON wishlist_items(wishlist_id);
CREATE INDEX idx_wishlist_items_product_id  ON wishlist_items(product_id);

-- 17. audit_log (5000 rows) — NO FK on user_id, NO index on user_id (intentional)
CREATE TABLE audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER,                      -- NO FK, NO index — intentional
  action     TEXT    NOT NULL,
  table_name TEXT    NOT NULL,
  record_id  INTEGER,
  old_data   TEXT,                          -- JSON stored as TEXT
  new_data   TEXT,                          -- JSON stored as TEXT
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
-- Intentionally NO index on audit_log.user_id

-- 18. settings (50 rows) — NO indexes beyond PK (intentional)
CREATE TABLE settings (
  id    INTEGER PRIMARY KEY AUTOINCREMENT,
  key   TEXT    UNIQUE NOT NULL,
  value TEXT    NOT NULL
);
-- Intentionally no additional indexes

-- 19. notifications (3000 rows) — user_id FK but NO index (intentional)
CREATE TABLE notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),  -- FK but NO INDEX (intentional)
  type       TEXT    NOT NULL,
  title      TEXT    NOT NULL,
  body       TEXT,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
-- Intentionally NO index on notifications.user_id

-- 20. sessions (1000 rows)
CREATE TABLE sessions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  token      TEXT    UNIQUE NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  expires_at TEXT    NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_sessions_user_id    ON sessions(user_id);
CREATE INDEX idx_sessions_expires_at ON sessions(expires_at);


-- =============================================================================
-- SEED DATA
-- =============================================================================

-- 1. users (500 rows)
--    phone: nullable but zero NULLs (NOT-NULL candidate)
--    bio: nullable, ~14% NULLs (every 7th row)
INSERT INTO users (email, name, phone, bio, status, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 500
)
SELECT
  'user' || x || '@example.com',
  'User ' || x,
  '+1-555-' || printf('%04d', x),
  CASE WHEN x % 7 = 0 THEN NULL ELSE 'Bio for user ' || x END,
  CASE x % 4 WHEN 0 THEN 'inactive' ELSE 'active' END,
  datetime('now', '-' || (x * 2) || ' hours')
FROM cnt;

-- 2. addresses (400 rows)
INSERT INTO addresses (user_id, label, line1, city, state, postal_code, country, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 400
)
SELECT
  ((x - 1) % 500) + 1,
  CASE x % 3 WHEN 0 THEN 'work' WHEN 1 THEN 'home' ELSE 'other' END,
  x || ' Main St',
  CASE x % 5
    WHEN 0 THEN 'New York'
    WHEN 1 THEN 'Los Angeles'
    WHEN 2 THEN 'Chicago'
    WHEN 3 THEN 'Houston'
    ELSE 'Phoenix'
  END,
  CASE x % 5
    WHEN 0 THEN 'NY'
    WHEN 1 THEN 'CA'
    WHEN 2 THEN 'IL'
    WHEN 3 THEN 'TX'
    ELSE 'AZ'
  END,
  printf('%05d', 10000 + (x * 13) % 90000),
  'US',
  datetime('now', '-' || (x * 3) || ' hours')
FROM cnt;

-- 3. categories (20 rows, with parent_id self-reference)
INSERT INTO categories (name, parent_id, sort_order) VALUES
  ('Electronics',       NULL, 1),
  ('Computers',         1,    1),
  ('Smartphones',       1,    2),
  ('Audio',             1,    3),
  ('Clothing',          NULL, 2),
  ('Men''s Clothing',   5,    1),
  ('Women''s Clothing', 5,    2),
  ('Kids'' Clothing',   5,    3),
  ('Home & Garden',     NULL, 3),
  ('Furniture',         9,    1),
  ('Kitchen',           9,    2),
  ('Garden Tools',      9,    3),
  ('Books',             NULL, 4),
  ('Fiction',           13,   1),
  ('Non-Fiction',       13,   2),
  ('Technical',         13,   3),
  ('Sports',            NULL, 5),
  ('Team Sports',       17,   1),
  ('Individual Sports', 17,   2),
  ('Fitness',           17,   3);

-- 4. tags (50 rows)
INSERT INTO tags (name)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 50
)
SELECT
  CASE x % 10
    WHEN 1 THEN 'sale'
    WHEN 2 THEN 'new-arrival'
    WHEN 3 THEN 'bestseller'
    WHEN 4 THEN 'clearance'
    WHEN 5 THEN 'featured'
    WHEN 6 THEN 'limited-edition'
    WHEN 7 THEN 'eco-friendly'
    WHEN 8 THEN 'premium'
    WHEN 9 THEN 'bundle'
    ELSE 'seasonal'
  END || '-' || ((x - 1) / 10 + 1)
FROM cnt;

-- 5. products (200 rows)
--    sku: nullable but zero NULLs (NOT-NULL candidate)
--    description: nullable, ~20% NULLs (every 5th row)
INSERT INTO products (name, sku, category_id, price, description, status, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 200
)
SELECT
  'Product ' || x,
  'SKU-' || printf('%06d', x),
  ((x - 1) % 20) + 1,
  ROUND(9.99 + (x * 7.77 % 500), 2),
  CASE WHEN x % 5 = 0 THEN NULL ELSE 'Description for product ' || x END,
  CASE WHEN x % 10 = 0 THEN 'inactive' ELSE 'active' END,
  datetime('now', '-' || (x * 5) || ' hours')
FROM cnt;

-- 6. product_images (600 rows)
INSERT INTO product_images (product_id, url, sort_order, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 600
)
SELECT
  ((x - 1) % 200) + 1,
  'https://cdn.example.com/images/product-' || (((x - 1) % 200) + 1) || '-' || ((x - 1) / 200 + 1) || '.jpg',
  (x - 1) / 200,
  datetime('now', '-' || (x * 2) || ' hours')
FROM cnt;

-- 7. product_tags (800 rows, composite PK)
--    Use modular arithmetic to avoid duplicates
INSERT INTO product_tags (product_id, tag_id)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 800
)
SELECT
  ((x - 1) % 200) + 1,
  ((x * 7 - 1) % 50) + 1
FROM cnt
WHERE 1=1
ON CONFLICT(product_id, tag_id) DO NOTHING;

-- 8. orders (2000 rows)
--    status: nullable but zero NULLs (NOT-NULL candidate)
--    shipping_address_id: FK but NO index (intentional)
INSERT INTO orders (user_id, shipping_address_id, status, total_amount, notes, created_at, updated_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 2000
)
SELECT
  ((x - 1) % 500) + 1,
  CASE WHEN x % 8 = 0 THEN NULL ELSE ((x - 1) % 400) + 1 END,
  CASE x % 5
    WHEN 0 THEN 'pending'
    WHEN 1 THEN 'processing'
    WHEN 2 THEN 'shipped'
    WHEN 3 THEN 'delivered'
    ELSE 'completed'
  END,
  ROUND(19.99 + (x * 3.33 % 1000), 2),
  CASE WHEN x % 15 = 0 THEN 'Rush delivery requested' ELSE NULL END,
  datetime('now', '-' || (x * 1) || ' hours'),
  datetime('now', '-' || (x * 1 - 2) || ' hours')
FROM cnt;

-- 9. order_items (5000 rows)
INSERT INTO order_items (order_id, product_id, quantity, unit_price, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 5000
)
SELECT
  ((x - 1) % 2000) + 1,
  ((x * 3 - 1) % 200) + 1,
  (x % 5) + 1,
  ROUND(9.99 + (x * 2.22 % 500), 2),
  datetime('now', '-' || x || ' hours')
FROM cnt;

-- 10. payments (1800 rows)
INSERT INTO payments (order_id, amount, method, status, transaction_id, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 1800
)
SELECT
  ((x - 1) % 2000) + 1,
  ROUND(19.99 + (x * 4.44 % 1000), 2),
  CASE x % 4
    WHEN 0 THEN 'credit_card'
    WHEN 1 THEN 'debit_card'
    WHEN 2 THEN 'paypal'
    ELSE 'bank_transfer'
  END,
  CASE x % 6
    WHEN 0 THEN 'pending'
    WHEN 1 THEN 'failed'
    ELSE 'completed'
  END,
  'TXN-' || printf('%08d', x),
  datetime('now', '-' || x || ' hours')
FROM cnt;

-- 11. shipments (1500 rows)
INSERT INTO shipments (order_id, carrier, tracking_number, status, shipped_at, delivered_at, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 1500
)
SELECT
  ((x - 1) % 2000) + 1,
  CASE x % 4
    WHEN 0 THEN 'USPS'
    WHEN 1 THEN 'FedEx'
    WHEN 2 THEN 'UPS'
    ELSE 'DHL'
  END,
  'TRK-' || printf('%010d', x),
  CASE x % 3
    WHEN 0 THEN 'in_transit'
    WHEN 1 THEN 'delivered'
    ELSE 'out_for_delivery'
  END,
  datetime('now', '-' || (x + 24) || ' hours'),
  CASE WHEN x % 3 = 1 THEN datetime('now', '-' || x || ' hours') ELSE NULL END,
  datetime('now', '-' || (x + 48) || ' hours')
FROM cnt;

-- 12. refunds (200 rows)
INSERT INTO refunds (payment_id, amount, reason, status, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 200
)
SELECT
  ((x - 1) % 1800) + 1,
  ROUND(5.00 + (x * 2.50 % 200), 2),
  CASE x % 4
    WHEN 0 THEN 'Defective product'
    WHEN 1 THEN 'Wrong item shipped'
    WHEN 2 THEN 'Changed mind'
    ELSE 'Late delivery'
  END,
  CASE x % 3
    WHEN 0 THEN 'pending'
    WHEN 1 THEN 'processed'
    ELSE 'rejected'
  END,
  datetime('now', '-' || (x * 3) || ' hours')
FROM cnt;

-- 13. reviews (800 rows)
--     comment: nullable, ~25% NULLs (every 4th row)
INSERT INTO reviews (user_id, product_id, rating, comment, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 800
)
SELECT
  ((x - 1) % 500) + 1,
  ((x - 1) % 200) + 1,
  (x % 5) + 1,
  CASE WHEN x % 4 = 0 THEN NULL ELSE 'Review comment for entry ' || x || '. Great product overall.' END,
  datetime('now', '-' || (x * 2) || ' hours')
FROM cnt;

-- 14. review_votes (2000 rows)
INSERT INTO review_votes (review_id, user_id, vote, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 2000
)
SELECT
  ((x - 1) % 800) + 1,
  ((x * 3 - 1) % 500) + 1,
  CASE WHEN x % 3 = 0 THEN -1 ELSE 1 END,
  datetime('now', '-' || x || ' hours')
FROM cnt;

-- 15. wishlists (300 rows)
INSERT INTO wishlists (user_id, name, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 300
)
SELECT
  ((x - 1) % 500) + 1,
  'Wishlist ' || x,
  datetime('now', '-' || (x * 4) || ' hours')
FROM cnt;

-- 16. wishlist_items (1000 rows)
INSERT INTO wishlist_items (wishlist_id, product_id, added_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 1000
)
SELECT
  ((x - 1) % 300) + 1,
  ((x * 3 - 1) % 200) + 1,
  datetime('now', '-' || (x * 2) || ' hours')
FROM cnt;

-- 17. audit_log (5000 rows)
--     user_id: NO FK, NO index — intentional
--     Most rows reference valid users, but some will be orphaned (see below)
INSERT INTO audit_log (user_id, action, table_name, record_id, old_data, new_data, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 5000
)
SELECT
  ((x - 1) % 500) + 1,
  CASE x % 5
    WHEN 0 THEN 'INSERT'
    WHEN 1 THEN 'UPDATE'
    WHEN 2 THEN 'DELETE'
    WHEN 3 THEN 'LOGIN'
    ELSE 'LOGOUT'
  END,
  CASE x % 6
    WHEN 0 THEN 'users'
    WHEN 1 THEN 'orders'
    WHEN 2 THEN 'products'
    WHEN 3 THEN 'payments'
    WHEN 4 THEN 'reviews'
    ELSE 'sessions'
  END,
  x,
  CASE WHEN x % 3 = 0 THEN '{"status":"old_value_' || x || '"}' ELSE NULL END,
  '{"status":"new_value_' || x || '"}',
  datetime('now', '-' || x || ' minutes')
FROM cnt;

-- 18. settings (50 rows)
INSERT INTO settings (key, value)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 50
)
SELECT
  CASE x % 10
    WHEN 1 THEN 'site.name'
    WHEN 2 THEN 'site.url'
    WHEN 3 THEN 'mail.host'
    WHEN 4 THEN 'mail.port'
    WHEN 5 THEN 'cache.ttl'
    WHEN 6 THEN 'auth.timeout'
    WHEN 7 THEN 'upload.max_size'
    WHEN 8 THEN 'log.level'
    WHEN 9 THEN 'feature.flag'
    ELSE 'misc.config'
  END || '.' || ((x - 1) / 10 + 1),
  'value_' || x
FROM cnt;

-- 19. notifications (3000 rows)
--     user_id: FK but NO index — intentional
INSERT INTO notifications (user_id, type, title, body, is_read, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 3000
)
SELECT
  ((x - 1) % 500) + 1,
  CASE x % 5
    WHEN 0 THEN 'order_update'
    WHEN 1 THEN 'promotion'
    WHEN 2 THEN 'review_reply'
    WHEN 3 THEN 'shipment_update'
    ELSE 'system'
  END,
  'Notification ' || x,
  'Body of notification ' || x || '. Please check your account for details.',
  x % 2,
  datetime('now', '-' || x || ' minutes')
FROM cnt;

-- 20. sessions (1000 rows)
INSERT INTO sessions (user_id, token, ip_address, user_agent, expires_at, created_at)
WITH RECURSIVE cnt(x) AS (
  SELECT 1 UNION ALL SELECT x+1 FROM cnt WHERE x < 1000
)
SELECT
  ((x - 1) % 500) + 1,
  'sess-' || lower(hex(randomblob(16))) || '-' || x,
  '192.168.' || (x % 256) || '.' || ((x * 7) % 256),
  CASE x % 4
    WHEN 0 THEN 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0'
    WHEN 1 THEN 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/17.0'
    WHEN 2 THEN 'Mozilla/5.0 (X11; Linux x86_64) Firefox/121.0'
    ELSE 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile/15E148'
  END,
  datetime('now', '+' || (x % 720) || ' hours'),
  datetime('now', '-' || (x * 1) || ' hours')
FROM cnt;


-- =============================================================================
-- INTENTIONAL ORPHAN ROWS in audit_log
-- Disable FK enforcement temporarily to insert orphaned references
-- =============================================================================
PRAGMA foreign_keys = OFF;

-- Insert audit_log rows with user_id values that do NOT exist in users table
INSERT INTO audit_log (user_id, action, table_name, record_id, old_data, new_data, created_at)
VALUES
  (9901, 'UPDATE', 'users',    9901, '{"name":"old"}', '{"name":"ghost1"}', datetime('now', '-10 minutes')),
  (9902, 'DELETE', 'orders',   9902, '{"status":"pending"}', NULL,          datetime('now', '-9 minutes')),
  (9903, 'INSERT', 'products', 9903, NULL, '{"name":"phantom"}',            datetime('now', '-8 minutes')),
  (9904, 'UPDATE', 'payments', 9904, '{"amount":100}', '{"amount":0}',     datetime('now', '-7 minutes')),
  (9905, 'LOGIN',  'sessions', 9905, NULL, '{"ip":"10.0.0.1"}',            datetime('now', '-6 minutes')),
  (9906, 'UPDATE', 'users',    9906, '{"status":"active"}', '{"status":"deleted"}', datetime('now', '-5 minutes')),
  (9907, 'DELETE', 'reviews',  9907, '{"rating":5}', NULL,                 datetime('now', '-4 minutes')),
  (9908, 'INSERT', 'orders',   9908, NULL, '{"total":999.99}',             datetime('now', '-3 minutes')),
  (9909, 'LOGOUT', 'sessions', 9909, NULL, '{"reason":"timeout"}',         datetime('now', '-2 minutes')),
  (9910, 'UPDATE', 'products', 9910, '{"price":50}', '{"price":0}',        datetime('now', '-1 minutes'));

PRAGMA foreign_keys = ON;


-- =============================================================================
-- ANALYZE — gather statistics for SQLite query planner
-- =============================================================================
ANALYZE;
