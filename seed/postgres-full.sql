-- =============================================================================
-- postgres-full.sql — Production-like e-commerce seed for dbtest health checks
-- =============================================================================
--
-- INTENTIONAL ISSUES EMBEDDED (for health-check skill detection):
--
--  1. FK VIOLATIONS (integrity skill):
--     - 5 orders with user_id = 99999 (nonexistent user)
--     - 3 order_items with product_id = 99999 (nonexistent product)
--     - 20 audit_log rows with user_id 99990..99999 (no FK constraint at all)
--
--  2. UNINDEXED FOREIGN KEYS (indexing skill):
--     - orders.shipping_address_id  — FK exists, NO index
--     - notifications.user_id       — FK exists, NO index
--     - audit_log.user_id           — no FK AND no index
--
--  3. NOT NULL CANDIDATES (schema skill):
--     - users.phone       — nullable column, but 0 NULLs across 500 rows
--     - products.sku       — nullable column, but 0 NULLs across 200 rows
--     - orders.status      — nullable column, but 0 NULLs across 2000+ rows
--
--  4. MISSING INDEXES (indexing / performance skill):
--     - settings table has NO indexes beyond PK
--
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- Drop existing tables (reverse dependency order)
-- ---------------------------------------------------------------------------
DROP TABLE IF EXISTS sessions CASCADE;
DROP TABLE IF EXISTS notifications CASCADE;
DROP TABLE IF EXISTS settings CASCADE;
DROP TABLE IF EXISTS audit_log CASCADE;
DROP TABLE IF EXISTS wishlist_items CASCADE;
DROP TABLE IF EXISTS wishlists CASCADE;
DROP TABLE IF EXISTS review_votes CASCADE;
DROP TABLE IF EXISTS reviews CASCADE;
DROP TABLE IF EXISTS refunds CASCADE;
DROP TABLE IF EXISTS shipments CASCADE;
DROP TABLE IF EXISTS payments CASCADE;
DROP TABLE IF EXISTS order_items CASCADE;
DROP TABLE IF EXISTS orders CASCADE;
DROP TABLE IF EXISTS product_tags CASCADE;
DROP TABLE IF EXISTS product_images CASCADE;
DROP TABLE IF EXISTS products CASCADE;
DROP TABLE IF EXISTS tags CASCADE;
DROP TABLE IF EXISTS categories CASCADE;
DROP TABLE IF EXISTS addresses CASCADE;
DROP TABLE IF EXISTS users CASCADE;

-- ===========================================================================
-- 1. users (500 rows)
-- ===========================================================================
CREATE TABLE users (
    id         SERIAL PRIMARY KEY,
    email      VARCHAR(255) UNIQUE NOT NULL,
    name       VARCHAR(255) NOT NULL,
    phone      VARCHAR(50),              -- NOT NULL candidate: every row will have a value
    bio        TEXT,                      -- nullable, some NULLs
    status     VARCHAR(20) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT now()
);

INSERT INTO users (email, name, phone, bio, status, created_at)
SELECT
    'user' || gs || '@example.com',
    'User ' || gs,
    '+1-555-' || lpad((gs * 17 % 10000)::text, 4, '0'),
    CASE WHEN gs % 5 = 0 THEN NULL ELSE 'Bio for user ' || gs END,
    CASE gs % 4
        WHEN 0 THEN 'active'
        WHEN 1 THEN 'active'
        WHEN 2 THEN 'active'
        WHEN 3 THEN 'inactive'
    END,
    '2024-01-01'::timestamp + (gs * interval '4 hours')
FROM generate_series(1, 500) AS gs;

-- ===========================================================================
-- 2. addresses (400 rows)
-- ===========================================================================
CREATE TABLE addresses (
    id      SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id),
    street  VARCHAR(255) NOT NULL,
    city    VARCHAR(100) NOT NULL,
    state   VARCHAR(100),
    country VARCHAR(100) NOT NULL,
    zip     VARCHAR(20) NOT NULL
);

INSERT INTO addresses (user_id, street, city, state, country, zip)
SELECT
    (gs % 500) + 1,
    gs || ' Main St',
    (ARRAY['New York','Los Angeles','Chicago','Houston','Phoenix',
           'Philadelphia','San Antonio','San Diego','Dallas','Austin'])[gs % 10 + 1],
    (ARRAY['NY','CA','IL','TX','AZ','PA','TX','CA','TX','TX'])[gs % 10 + 1],
    'US',
    lpad((gs * 73 % 100000)::text, 5, '0')
FROM generate_series(1, 400) AS gs;

CREATE INDEX idx_addresses_user_id ON addresses(user_id);

-- ===========================================================================
-- 3. categories (20 rows, hierarchical via parent_id)
-- ===========================================================================
CREATE TABLE categories (
    id        SERIAL PRIMARY KEY,
    name      VARCHAR(100) NOT NULL,
    parent_id INT REFERENCES categories(id)
);

INSERT INTO categories (name, parent_id) VALUES
    ('Electronics', NULL),
    ('Clothing', NULL),
    ('Home & Garden', NULL),
    ('Sports', NULL),
    ('Books', NULL),
    ('Phones', 1),
    ('Laptops', 1),
    ('Accessories', 1),
    ('Men', 2),
    ('Women', 2),
    ('Kitchen', 3),
    ('Furniture', 3),
    ('Outdoor', 4),
    ('Fitness', 4),
    ('Fiction', 5),
    ('Non-Fiction', 5),
    ('Tablets', 1),
    ('Kids', 2),
    ('Decor', 3),
    ('Team Sports', 4);

-- ===========================================================================
-- 4. tags (50 rows)
-- ===========================================================================
CREATE TABLE tags (
    id   SERIAL PRIMARY KEY,
    name VARCHAR(100) UNIQUE NOT NULL
);

INSERT INTO tags (name)
SELECT 'tag-' || gs
FROM generate_series(1, 50) AS gs;

-- ===========================================================================
-- 5. products (200 rows)
-- ===========================================================================
CREATE TABLE products (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(255) NOT NULL,
    category_id INT REFERENCES categories(id),
    price       NUMERIC(10,2) NOT NULL,
    sku         VARCHAR(50),              -- NOT NULL candidate: every row will have a value
    description TEXT,                     -- nullable, some NULLs
    created_by  INT REFERENCES users(id),
    weight      NUMERIC(8,2),
    created_at  TIMESTAMP NOT NULL DEFAULT now()
);

INSERT INTO products (name, category_id, price, sku, description, created_by, weight, created_at)
SELECT
    'Product ' || gs,
    (gs % 20) + 1,
    round((10 + (gs * 7.3 % 500))::numeric, 2),
    'SKU-' || lpad(gs::text, 5, '0'),
    CASE WHEN gs % 4 = 0 THEN NULL ELSE 'Description for product ' || gs END,
    (gs % 500) + 1,
    round((0.5 + (gs * 3.7 % 50))::numeric, 2),
    '2024-02-01'::timestamp + (gs * interval '2 hours')
FROM generate_series(1, 200) AS gs;

CREATE INDEX idx_products_category_id ON products(category_id);
CREATE INDEX idx_products_created_by ON products(created_by);

-- ===========================================================================
-- 6. product_images (600 rows)
-- ===========================================================================
CREATE TABLE product_images (
    id         SERIAL PRIMARY KEY,
    product_id INT NOT NULL REFERENCES products(id),
    url        VARCHAR(500) NOT NULL,
    sort_order INT DEFAULT 0
);

INSERT INTO product_images (product_id, url, sort_order)
SELECT
    (gs % 200) + 1,
    'https://cdn.example.com/images/product-' || ((gs % 200) + 1) || '-' || (gs % 3 + 1) || '.jpg',
    gs % 3
FROM generate_series(1, 600) AS gs;

CREATE INDEX idx_product_images_product_id ON product_images(product_id);

-- ===========================================================================
-- 7. product_tags (800 rows)
-- ===========================================================================
CREATE TABLE product_tags (
    product_id INT REFERENCES products(id),
    tag_id     INT REFERENCES tags(id),
    PRIMARY KEY (product_id, tag_id)
);

INSERT INTO product_tags (product_id, tag_id)
SELECT DISTINCT
    (gs % 200) + 1,
    (gs * 7 % 50) + 1
FROM generate_series(1, 1200) AS gs
ON CONFLICT DO NOTHING;

-- Trim to ~800 if we generated more (the DISTINCT + conflict handling keeps it safe)

-- ===========================================================================
-- 8. orders (2000 rows)
--    NOTE: shipping_address_id has FK but NO INDEX (intentional issue)
-- ===========================================================================
CREATE TABLE orders (
    id                  SERIAL PRIMARY KEY,
    user_id             INT REFERENCES users(id),
    shipping_address_id INT REFERENCES addresses(id),  -- NO INDEX — intentional
    status              VARCHAR(30),                    -- NOT NULL candidate: every row will have a value
    total               NUMERIC(10,2) NOT NULL,
    ordered_at          TIMESTAMP NOT NULL DEFAULT now()
);

-- Insert 1995 valid orders
INSERT INTO orders (user_id, shipping_address_id, status, total, ordered_at)
SELECT
    (gs % 500) + 1,
    (gs % 400) + 1,
    CASE gs % 5
        WHEN 0 THEN 'pending'
        WHEN 1 THEN 'processing'
        WHEN 2 THEN 'shipped'
        WHEN 3 THEN 'delivered'
        WHEN 4 THEN 'delivered'
    END,
    round((20 + (gs * 13.7 % 980))::numeric, 2),
    '2024-03-01'::timestamp + (gs * interval '30 minutes')
FROM generate_series(1, 1995) AS gs;

-- Insert 5 orders with FK violation: user_id = 99999 (nonexistent)
-- We must disable the FK check temporarily
ALTER TABLE orders DROP CONSTRAINT orders_user_id_fkey;

INSERT INTO orders (user_id, shipping_address_id, status, total, ordered_at)
SELECT
    99999,
    (gs % 400) + 1,
    'pending',
    round((50 + gs * 10.5)::numeric, 2),
    '2024-06-01'::timestamp + (gs * interval '1 day')
FROM generate_series(1, 5) AS gs;

-- Re-add FK without validation so existing violations stay
ALTER TABLE orders ADD CONSTRAINT orders_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES users(id) NOT VALID;

-- ===========================================================================
-- 9. order_items (5000 rows)
--    NOTE: includes 3 rows referencing product_id = 99999 (FK violation)
-- ===========================================================================
CREATE TABLE order_items (
    id         SERIAL PRIMARY KEY,
    order_id   INT NOT NULL REFERENCES orders(id),
    product_id INT NOT NULL REFERENCES products(id),
    quantity   INT NOT NULL DEFAULT 1,
    unit_price NUMERIC(10,2) NOT NULL
);

-- Insert 4997 valid rows
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT
    (gs % 2000) + 1,
    (gs % 200) + 1,
    (gs % 5) + 1,
    round((5 + (gs * 3.3 % 200))::numeric, 2)
FROM generate_series(1, 4997) AS gs;

-- Insert 3 rows with FK violation: product_id = 99999
ALTER TABLE order_items DROP CONSTRAINT order_items_product_id_fkey;

INSERT INTO order_items (order_id, product_id, quantity, unit_price)
VALUES
    (1, 99999, 1, 29.99),
    (2, 99999, 2, 49.99),
    (3, 99999, 3, 19.99);

ALTER TABLE order_items ADD CONSTRAINT order_items_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES products(id) NOT VALID;

CREATE INDEX idx_order_items_order_id ON order_items(order_id);
CREATE INDEX idx_order_items_product_id ON order_items(product_id);

-- ===========================================================================
-- 10. payments (1800 rows)
-- ===========================================================================
CREATE TABLE payments (
    id      SERIAL PRIMARY KEY,
    order_id INT NOT NULL REFERENCES orders(id),
    amount   NUMERIC(10,2) NOT NULL,
    method   VARCHAR(50) NOT NULL,
    status   VARCHAR(30) NOT NULL,
    paid_at  TIMESTAMP
);

INSERT INTO payments (order_id, amount, method, status, paid_at)
SELECT
    (gs % 2000) + 1,
    round((10 + (gs * 11.1 % 500))::numeric, 2),
    (ARRAY['credit_card','debit_card','paypal','bank_transfer','apple_pay'])[gs % 5 + 1],
    CASE gs % 4
        WHEN 0 THEN 'completed'
        WHEN 1 THEN 'completed'
        WHEN 2 THEN 'completed'
        WHEN 3 THEN 'pending'
    END,
    '2024-03-01'::timestamp + (gs * interval '35 minutes')
FROM generate_series(1, 1800) AS gs;

CREATE INDEX idx_payments_order_id ON payments(order_id);

-- ===========================================================================
-- 11. shipments (1500 rows)
-- ===========================================================================
CREATE TABLE shipments (
    id              SERIAL PRIMARY KEY,
    order_id        INT NOT NULL REFERENCES orders(id),
    address_id      INT NOT NULL REFERENCES addresses(id),
    carrier         VARCHAR(100) NOT NULL,
    tracking_number VARCHAR(100),
    shipped_at      TIMESTAMP,
    delivered_at    TIMESTAMP
);

INSERT INTO shipments (order_id, address_id, carrier, tracking_number, shipped_at, delivered_at)
SELECT
    (gs % 2000) + 1,
    (gs % 400) + 1,
    (ARRAY['UPS','FedEx','USPS','DHL','Amazon'])[gs % 5 + 1],
    'TRK-' || lpad(gs::text, 10, '0'),
    '2024-03-05'::timestamp + (gs * interval '40 minutes'),
    CASE WHEN gs % 3 = 0 THEN NULL
         ELSE '2024-03-08'::timestamp + (gs * interval '40 minutes')
    END
FROM generate_series(1, 1500) AS gs;

CREATE INDEX idx_shipments_order_id ON shipments(order_id);
CREATE INDEX idx_shipments_address_id ON shipments(address_id);

-- ===========================================================================
-- 12. refunds (200 rows)
-- ===========================================================================
CREATE TABLE refunds (
    id          SERIAL PRIMARY KEY,
    payment_id  INT NOT NULL REFERENCES payments(id),
    amount      NUMERIC(10,2) NOT NULL,
    reason      TEXT,
    refunded_at TIMESTAMP
);

INSERT INTO refunds (payment_id, amount, reason, refunded_at)
SELECT
    (gs % 1800) + 1,
    round((5 + (gs * 3.3 % 100))::numeric, 2),
    CASE gs % 4
        WHEN 0 THEN 'Defective product'
        WHEN 1 THEN 'Wrong item shipped'
        WHEN 2 THEN 'Customer changed mind'
        WHEN 3 THEN NULL
    END,
    '2024-04-01'::timestamp + (gs * interval '3 hours')
FROM generate_series(1, 200) AS gs;

CREATE INDEX idx_refunds_payment_id ON refunds(payment_id);

-- ===========================================================================
-- 13. reviews (800 rows)
-- ===========================================================================
CREATE TABLE reviews (
    id         SERIAL PRIMARY KEY,
    user_id    INT NOT NULL REFERENCES users(id),
    product_id INT NOT NULL REFERENCES products(id),
    rating     INT NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment    TEXT,                     -- nullable, some NULLs
    created_at TIMESTAMP NOT NULL DEFAULT now()
);

INSERT INTO reviews (user_id, product_id, rating, comment, created_at)
SELECT
    (gs % 500) + 1,
    (gs % 200) + 1,
    (gs % 5) + 1,
    CASE WHEN gs % 6 = 0 THEN NULL ELSE 'Review comment #' || gs END,
    '2024-03-15'::timestamp + (gs * interval '1 hour')
FROM generate_series(1, 800) AS gs;

CREATE INDEX idx_reviews_user_id ON reviews(user_id);
CREATE INDEX idx_reviews_product_id ON reviews(product_id);

-- ===========================================================================
-- 14. review_votes (2000 rows)
-- ===========================================================================
CREATE TABLE review_votes (
    id        SERIAL PRIMARY KEY,
    review_id INT NOT NULL REFERENCES reviews(id),
    user_id   INT NOT NULL REFERENCES users(id),
    vote      SMALLINT NOT NULL CHECK (vote IN (-1, 1))
);

INSERT INTO review_votes (review_id, user_id, vote)
SELECT
    (gs % 800) + 1,
    ((gs * 3) % 500) + 1,
    CASE WHEN gs % 3 = 0 THEN -1 ELSE 1 END
FROM generate_series(1, 2000) AS gs;

CREATE INDEX idx_review_votes_review_id ON review_votes(review_id);
CREATE INDEX idx_review_votes_user_id ON review_votes(user_id);

-- ===========================================================================
-- 15. wishlists (300 rows)
-- ===========================================================================
CREATE TABLE wishlists (
    id         SERIAL PRIMARY KEY,
    user_id    INT NOT NULL REFERENCES users(id),
    name       VARCHAR(255) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT now()
);

INSERT INTO wishlists (user_id, name, created_at)
SELECT
    (gs % 500) + 1,
    'Wishlist ' || gs,
    '2024-04-01'::timestamp + (gs * interval '2 hours')
FROM generate_series(1, 300) AS gs;

CREATE INDEX idx_wishlists_user_id ON wishlists(user_id);

-- ===========================================================================
-- 16. wishlist_items (1000 rows)
-- ===========================================================================
CREATE TABLE wishlist_items (
    id          SERIAL PRIMARY KEY,
    wishlist_id INT NOT NULL REFERENCES wishlists(id),
    product_id  INT NOT NULL REFERENCES products(id),
    added_at    TIMESTAMP NOT NULL DEFAULT now()
);

INSERT INTO wishlist_items (wishlist_id, product_id, added_at)
SELECT
    (gs % 300) + 1,
    (gs % 200) + 1,
    '2024-04-05'::timestamp + (gs * interval '30 minutes')
FROM generate_series(1, 1000) AS gs;

CREATE INDEX idx_wishlist_items_wishlist_id ON wishlist_items(wishlist_id);
CREATE INDEX idx_wishlist_items_product_id ON wishlist_items(product_id);

-- ===========================================================================
-- 17. audit_log (5000 rows)
--     NO FK constraint on user_id — intentional
--     NO INDEX on user_id — intentional
--     20 rows reference nonexistent users (99990..99999)
-- ===========================================================================
CREATE TABLE audit_log (
    id          SERIAL PRIMARY KEY,
    user_id     INT,                      -- NO FK, NO INDEX — intentional
    action      VARCHAR(100) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id   INT,
    details     JSONB,
    created_at  TIMESTAMP NOT NULL DEFAULT now()
);

-- Insert 4980 valid rows
INSERT INTO audit_log (user_id, action, entity_type, entity_id, details, created_at)
SELECT
    (gs % 500) + 1,
    (ARRAY['create','update','delete','view','login','logout'])[gs % 6 + 1],
    (ARRAY['order','product','user','payment','review'])[gs % 5 + 1],
    gs,
    jsonb_build_object('ip', '192.168.' || (gs % 256) || '.' || (gs * 3 % 256),
                       'agent', 'Mozilla/5.0'),
    '2024-01-01'::timestamp + (gs * interval '6 minutes')
FROM generate_series(1, 4980) AS gs;

-- Insert 20 orphaned rows referencing nonexistent users (99990..99999, 2 rows each)
INSERT INTO audit_log (user_id, action, entity_type, entity_id, details, created_at)
SELECT
    99990 + (gs % 10),
    'login',
    'user',
    99990 + (gs % 10),
    jsonb_build_object('ip', '10.0.0.' || gs, 'agent', 'Bot/1.0'),
    '2024-06-15'::timestamp + (gs * interval '1 hour')
FROM generate_series(1, 20) AS gs;

-- ===========================================================================
-- 18. settings (50 rows)
--     NO INDEXES beyond PK — intentional
-- ===========================================================================
CREATE TABLE settings (
    id         SERIAL PRIMARY KEY,
    key        VARCHAR(255) UNIQUE NOT NULL,
    value      TEXT NOT NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT now()
);

INSERT INTO settings (key, value, updated_at)
SELECT
    'setting.' || (ARRAY['site','email','payment','shipping','tax',
                         'seo','analytics','cache','security','feature'])[((gs - 1) / 5) % 10 + 1]
        || '.' || (ARRAY['enabled','timeout','limit','url','key'])[gs % 5 + 1],
    CASE gs % 3
        WHEN 0 THEN 'true'
        WHEN 1 THEN (gs * 42 % 1000)::text
        WHEN 2 THEN 'https://api.example.com/v' || (gs % 3 + 1)
    END,
    '2024-05-01'::timestamp + (gs * interval '6 hours')
FROM generate_series(1, 50) AS gs;

-- ===========================================================================
-- 19. notifications (3000 rows)
--     user_id has FK but NO INDEX — intentional
-- ===========================================================================
CREATE TABLE notifications (
    id         SERIAL PRIMARY KEY,
    user_id    INT REFERENCES users(id),  -- NO INDEX — intentional
    type       VARCHAR(50) NOT NULL,
    message    TEXT NOT NULL,
    read       BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT now()
);

INSERT INTO notifications (user_id, type, message, read, created_at)
SELECT
    (gs % 500) + 1,
    (ARRAY['order_update','promotion','system','review_reply','shipment','payment'])[gs % 6 + 1],
    'Notification message #' || gs,
    gs % 4 = 0,
    '2024-03-01'::timestamp + (gs * interval '10 minutes')
FROM generate_series(1, 3000) AS gs;

-- ===========================================================================
-- 20. sessions (1000 rows)
-- ===========================================================================
CREATE TABLE sessions (
    id         SERIAL PRIMARY KEY,
    user_id    INT NOT NULL REFERENCES users(id),
    token      VARCHAR(255) UNIQUE NOT NULL,
    ip_address VARCHAR(45),
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT now()
);

INSERT INTO sessions (user_id, token, ip_address, expires_at, created_at)
SELECT
    (gs % 500) + 1,
    'tok_' || md5(gs::text || 'salt'),
    '192.168.' || (gs % 256) || '.' || (gs * 7 % 256),
    '2024-07-01'::timestamp + (gs * interval '30 minutes'),
    '2024-06-01'::timestamp + (gs * interval '30 minutes')
FROM generate_series(1, 1000) AS gs;

CREATE INDEX idx_sessions_user_id ON sessions(user_id);

-- ===========================================================================
-- Final summary
-- ===========================================================================
-- Verify row counts
DO $$
DECLARE
    tbl  TEXT;
    cnt  BIGINT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'users','addresses','categories','tags','products',
        'product_images','product_tags','orders','order_items','payments',
        'shipments','refunds','reviews','review_votes','wishlists',
        'wishlist_items','audit_log','settings','notifications','sessions'
    ]
    LOOP
        EXECUTE format('SELECT count(*) FROM %I', tbl) INTO cnt;
        RAISE NOTICE '% — % rows', tbl, cnt;
    END LOOP;
END $$;

COMMIT;
