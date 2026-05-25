-- =============================================================================
-- mssql-full.sql — Production-like e-commerce seed for dbtest health checks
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
-- Load with:
--   sqlcmd -S localhost -U sa -P 'Str0ngP@ssw0rd!' -C -Q "CREATE DATABASE testdb"
--   sqlcmd -S localhost -U sa -P 'Str0ngP@ssw0rd!' -C -d testdb -i seed/mssql-full.sql
-- =============================================================================

SET NOCOUNT ON;

-- ---------------------------------------------------------------------------
-- Drop existing tables (reverse dependency order)
-- ---------------------------------------------------------------------------
IF OBJECT_ID('sessions', 'U') IS NOT NULL DROP TABLE sessions;
IF OBJECT_ID('notifications', 'U') IS NOT NULL DROP TABLE notifications;
IF OBJECT_ID('settings', 'U') IS NOT NULL DROP TABLE settings;
IF OBJECT_ID('audit_log', 'U') IS NOT NULL DROP TABLE audit_log;
IF OBJECT_ID('wishlist_items', 'U') IS NOT NULL DROP TABLE wishlist_items;
IF OBJECT_ID('wishlists', 'U') IS NOT NULL DROP TABLE wishlists;
IF OBJECT_ID('review_votes', 'U') IS NOT NULL DROP TABLE review_votes;
IF OBJECT_ID('reviews', 'U') IS NOT NULL DROP TABLE reviews;
IF OBJECT_ID('refunds', 'U') IS NOT NULL DROP TABLE refunds;
IF OBJECT_ID('shipments', 'U') IS NOT NULL DROP TABLE shipments;
IF OBJECT_ID('payments', 'U') IS NOT NULL DROP TABLE payments;
IF OBJECT_ID('order_items', 'U') IS NOT NULL DROP TABLE order_items;
IF OBJECT_ID('orders', 'U') IS NOT NULL DROP TABLE orders;
IF OBJECT_ID('product_tags', 'U') IS NOT NULL DROP TABLE product_tags;
IF OBJECT_ID('product_images', 'U') IS NOT NULL DROP TABLE product_images;
IF OBJECT_ID('products', 'U') IS NOT NULL DROP TABLE products;
IF OBJECT_ID('tags', 'U') IS NOT NULL DROP TABLE tags;
IF OBJECT_ID('categories', 'U') IS NOT NULL DROP TABLE categories;
IF OBJECT_ID('addresses', 'U') IS NOT NULL DROP TABLE addresses;
IF OBJECT_ID('users', 'U') IS NOT NULL DROP TABLE users;
GO

-- ===========================================================================
-- 1. users (500 rows)
-- ===========================================================================
CREATE TABLE users (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    email      VARCHAR(255) UNIQUE NOT NULL,
    name       VARCHAR(255) NOT NULL,
    phone      VARCHAR(50),
    bio        VARCHAR(MAX),
    status     VARCHAR(20) NOT NULL,
    created_at DATETIME2 NOT NULL DEFAULT GETDATE()
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 500
)
INSERT INTO users (email, name, phone, bio, status, created_at)
SELECT
    'user' + CAST(n AS VARCHAR) + '@example.com',
    'User ' + CAST(n AS VARCHAR),
    '+1-555-' + RIGHT('0000' + CAST((n * 17 % 10000) AS VARCHAR), 4),
    CASE WHEN n % 5 = 0 THEN NULL ELSE 'Bio for user ' + CAST(n AS VARCHAR) END,
    CASE n % 4
        WHEN 0 THEN 'active'
        WHEN 1 THEN 'active'
        WHEN 2 THEN 'active'
        WHEN 3 THEN 'inactive'
    END,
    DATEADD(HOUR, n * 4, '2024-01-01')
FROM nums
OPTION (MAXRECURSION 500);
GO

-- ===========================================================================
-- 2. addresses (400 rows)
-- ===========================================================================
CREATE TABLE addresses (
    id      INT IDENTITY(1,1) PRIMARY KEY,
    user_id INT REFERENCES users(id),
    street  VARCHAR(255) NOT NULL,
    city    VARCHAR(100) NOT NULL,
    state   VARCHAR(100),
    country VARCHAR(100) NOT NULL,
    zip     VARCHAR(20) NOT NULL
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 400
),
cities AS (
    SELECT n,
        CASE n % 10
            WHEN 0 THEN 'New York' WHEN 1 THEN 'Los Angeles' WHEN 2 THEN 'Chicago'
            WHEN 3 THEN 'Houston' WHEN 4 THEN 'Phoenix' WHEN 5 THEN 'Philadelphia'
            WHEN 6 THEN 'San Antonio' WHEN 7 THEN 'San Diego' WHEN 8 THEN 'Dallas'
            WHEN 9 THEN 'Austin'
        END AS city,
        CASE n % 10
            WHEN 0 THEN 'NY' WHEN 1 THEN 'CA' WHEN 2 THEN 'IL'
            WHEN 3 THEN 'TX' WHEN 4 THEN 'AZ' WHEN 5 THEN 'PA'
            WHEN 6 THEN 'TX' WHEN 7 THEN 'CA' WHEN 8 THEN 'TX'
            WHEN 9 THEN 'TX'
        END AS st
    FROM nums
)
INSERT INTO addresses (user_id, street, city, state, country, zip)
SELECT
    (n % 500) + 1,
    CAST(n AS VARCHAR) + ' Main St',
    city,
    st,
    'US',
    RIGHT('00000' + CAST((n * 73 % 100000) AS VARCHAR), 5)
FROM cities
OPTION (MAXRECURSION 400);

CREATE INDEX idx_addresses_user_id ON addresses(user_id);
GO

-- ===========================================================================
-- 3. categories (20 rows, hierarchical via parent_id)
-- ===========================================================================
CREATE TABLE categories (
    id        INT IDENTITY(1,1) PRIMARY KEY,
    name      VARCHAR(100) NOT NULL,
    parent_id INT REFERENCES categories(id)
);
GO

INSERT INTO categories (name, parent_id) VALUES
    ('Electronics', NULL), ('Clothing', NULL), ('Home & Garden', NULL),
    ('Sports', NULL), ('Books', NULL), ('Phones', 1), ('Laptops', 1),
    ('Accessories', 1), ('Men', 2), ('Women', 2), ('Kitchen', 3),
    ('Furniture', 3), ('Outdoor', 4), ('Fitness', 4), ('Fiction', 5),
    ('Non-Fiction', 5), ('Tablets', 1), ('Kids', 2), ('Decor', 3),
    ('Team Sports', 4);
GO

-- ===========================================================================
-- 4. tags (50 rows)
-- ===========================================================================
CREATE TABLE tags (
    id   INT IDENTITY(1,1) PRIMARY KEY,
    name VARCHAR(100) UNIQUE NOT NULL
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 50
)
INSERT INTO tags (name)
SELECT 'tag-' + CAST(n AS VARCHAR) FROM nums
OPTION (MAXRECURSION 50);
GO

-- ===========================================================================
-- 5. products (200 rows)
-- ===========================================================================
CREATE TABLE products (
    id          INT IDENTITY(1,1) PRIMARY KEY,
    name        VARCHAR(255) NOT NULL,
    category_id INT REFERENCES categories(id),
    price       DECIMAL(10,2) NOT NULL,
    sku         VARCHAR(50),
    description VARCHAR(MAX),
    created_by  INT REFERENCES users(id),
    weight      DECIMAL(8,2),
    created_at  DATETIME2 NOT NULL DEFAULT GETDATE()
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 200
)
INSERT INTO products (name, category_id, price, sku, description, created_by, weight, created_at)
SELECT
    'Product ' + CAST(n AS VARCHAR),
    (n % 20) + 1,
    ROUND(10 + (n * 7.3 % 500), 2),
    'SKU-' + RIGHT('00000' + CAST(n AS VARCHAR), 5),
    CASE WHEN n % 4 = 0 THEN NULL ELSE 'Description for product ' + CAST(n AS VARCHAR) END,
    (n % 500) + 1,
    ROUND(0.5 + (n * 3.7 % 50), 2),
    DATEADD(HOUR, n * 2, '2024-02-01')
FROM nums
OPTION (MAXRECURSION 200);

CREATE INDEX idx_products_category_id ON products(category_id);
CREATE INDEX idx_products_created_by ON products(created_by);
GO

-- ===========================================================================
-- 6. product_images (600 rows)
-- ===========================================================================
CREATE TABLE product_images (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    product_id INT NOT NULL REFERENCES products(id),
    url        VARCHAR(500) NOT NULL,
    sort_order INT DEFAULT 0
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 600
)
INSERT INTO product_images (product_id, url, sort_order)
SELECT
    (n % 200) + 1,
    'https://cdn.example.com/images/product-' + CAST((n % 200) + 1 AS VARCHAR) + '-' + CAST(n % 3 + 1 AS VARCHAR) + '.jpg',
    n % 3
FROM nums
OPTION (MAXRECURSION 600);

CREATE INDEX idx_product_images_product_id ON product_images(product_id);
GO

-- ===========================================================================
-- 7. product_tags (junction table)
-- ===========================================================================
CREATE TABLE product_tags (
    product_id INT REFERENCES products(id),
    tag_id     INT REFERENCES tags(id),
    PRIMARY KEY (product_id, tag_id)
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 800
)
INSERT INTO product_tags (product_id, tag_id)
SELECT DISTINCT
    (n % 200) + 1,
    (n * 7 % 50) + 1
FROM nums
OPTION (MAXRECURSION 800);
GO

-- ===========================================================================
-- 8. orders (2000 rows)
--    NOTE: shipping_address_id has FK but NO INDEX (intentional issue)
-- ===========================================================================
CREATE TABLE orders (
    id                  INT IDENTITY(1,1) PRIMARY KEY,
    user_id             INT REFERENCES users(id),
    shipping_address_id INT REFERENCES addresses(id),
    status              VARCHAR(30),
    total               DECIMAL(10,2) NOT NULL,
    ordered_at          DATETIME2 NOT NULL DEFAULT GETDATE()
);
GO

-- Insert 1995 valid orders
;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 1995
)
INSERT INTO orders (user_id, shipping_address_id, status, total, ordered_at)
SELECT
    (n % 500) + 1,
    (n % 400) + 1,
    CASE n % 5
        WHEN 0 THEN 'pending' WHEN 1 THEN 'processing'
        WHEN 2 THEN 'shipped' WHEN 3 THEN 'delivered' WHEN 4 THEN 'delivered'
    END,
    ROUND(20 + (n * 13.7 % 980), 2),
    DATEADD(MINUTE, n * 30, '2024-03-01')
FROM nums
OPTION (MAXRECURSION 2000);
GO

-- Insert 5 orders with FK violation: user_id = 99999 (nonexistent)
-- Drop FK constraint dynamically to allow invalid data
DECLARE @fk_name NVARCHAR(200);
SELECT @fk_name = fk.name
FROM sys.foreign_keys fk
JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
WHERE fk.parent_object_id = OBJECT_ID('orders')
  AND COL_NAME(fkc.parent_object_id, fkc.parent_column_id) = 'user_id';
IF @fk_name IS NOT NULL
    EXEC('ALTER TABLE orders DROP CONSTRAINT [' + @fk_name + ']');
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 5
)
INSERT INTO orders (user_id, shipping_address_id, status, total, ordered_at)
SELECT
    99999,
    (n % 400) + 1,
    'pending',
    ROUND(50 + n * 10.5, 2),
    DATEADD(DAY, n, '2024-06-01')
FROM nums
OPTION (MAXRECURSION 5);

-- Re-add FK with NOCHECK so existing violations stay
ALTER TABLE orders WITH NOCHECK ADD CONSTRAINT FK_orders_user_id
    FOREIGN KEY (user_id) REFERENCES users(id);
GO

-- ===========================================================================
-- 9. order_items (5000 rows)
-- ===========================================================================
CREATE TABLE order_items (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    order_id   INT NOT NULL REFERENCES orders(id),
    product_id INT NOT NULL REFERENCES products(id),
    quantity   INT NOT NULL DEFAULT 1,
    unit_price DECIMAL(10,2) NOT NULL
);
GO

-- Insert 4997 valid rows (batch in groups to avoid maxrecursion limits)
;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 2500
)
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT
    (n % 2000) + 1,
    (n % 200) + 1,
    (n % 5) + 1,
    ROUND(5 + (n * 3.3 % 200), 2)
FROM nums
OPTION (MAXRECURSION 2500);

;WITH nums AS (
    SELECT 2501 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 4997
)
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT
    (n % 2000) + 1,
    (n % 200) + 1,
    (n % 5) + 1,
    ROUND(5 + (n * 3.3 % 200), 2)
FROM nums
OPTION (MAXRECURSION 2500);
GO

-- Insert 3 rows with FK violation: product_id = 99999
DECLARE @fk_oi NVARCHAR(200);
SELECT @fk_oi = fk.name
FROM sys.foreign_keys fk
JOIN sys.foreign_key_columns fkc ON fk.object_id = fkc.constraint_object_id
WHERE fk.parent_object_id = OBJECT_ID('order_items')
  AND COL_NAME(fkc.parent_object_id, fkc.parent_column_id) = 'product_id';
IF @fk_oi IS NOT NULL
    EXEC('ALTER TABLE order_items DROP CONSTRAINT [' + @fk_oi + ']');
GO

INSERT INTO order_items (order_id, product_id, quantity, unit_price)
VALUES (1, 99999, 1, 29.99), (2, 99999, 2, 49.99), (3, 99999, 3, 19.99);

ALTER TABLE order_items WITH NOCHECK ADD CONSTRAINT FK_order_items_product_id
    FOREIGN KEY (product_id) REFERENCES products(id);

CREATE INDEX idx_order_items_order_id ON order_items(order_id);
CREATE INDEX idx_order_items_product_id ON order_items(product_id);
GO

-- ===========================================================================
-- 10. payments (1800 rows)
-- ===========================================================================
CREATE TABLE payments (
    id       INT IDENTITY(1,1) PRIMARY KEY,
    order_id INT NOT NULL REFERENCES orders(id),
    amount   DECIMAL(10,2) NOT NULL,
    method   VARCHAR(50) NOT NULL,
    status   VARCHAR(30) NOT NULL,
    paid_at  DATETIME2
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 1800
)
INSERT INTO payments (order_id, amount, method, status, paid_at)
SELECT
    (n % 2000) + 1,
    ROUND(10 + (n * 11.1 % 500), 2),
    CASE n % 5
        WHEN 0 THEN 'credit_card' WHEN 1 THEN 'debit_card' WHEN 2 THEN 'paypal'
        WHEN 3 THEN 'bank_transfer' WHEN 4 THEN 'apple_pay'
    END,
    CASE n % 4
        WHEN 0 THEN 'completed' WHEN 1 THEN 'completed'
        WHEN 2 THEN 'completed' WHEN 3 THEN 'pending'
    END,
    DATEADD(MINUTE, n * 35, '2024-03-01')
FROM nums
OPTION (MAXRECURSION 1800);

CREATE INDEX idx_payments_order_id ON payments(order_id);
GO

-- ===========================================================================
-- 11. shipments (1500 rows)
-- ===========================================================================
CREATE TABLE shipments (
    id              INT IDENTITY(1,1) PRIMARY KEY,
    order_id        INT NOT NULL REFERENCES orders(id),
    address_id      INT NOT NULL REFERENCES addresses(id),
    carrier         VARCHAR(100) NOT NULL,
    tracking_number VARCHAR(100),
    shipped_at      DATETIME2,
    delivered_at    DATETIME2
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 1500
)
INSERT INTO shipments (order_id, address_id, carrier, tracking_number, shipped_at, delivered_at)
SELECT
    (n % 2000) + 1,
    (n % 400) + 1,
    CASE n % 5
        WHEN 0 THEN 'UPS' WHEN 1 THEN 'FedEx' WHEN 2 THEN 'USPS'
        WHEN 3 THEN 'DHL' WHEN 4 THEN 'Amazon'
    END,
    'TRK-' + RIGHT('0000000000' + CAST(n AS VARCHAR), 10),
    DATEADD(MINUTE, n * 40, '2024-03-05'),
    CASE WHEN n % 3 = 0 THEN NULL
         ELSE DATEADD(MINUTE, n * 40, '2024-03-08')
    END
FROM nums
OPTION (MAXRECURSION 1500);

CREATE INDEX idx_shipments_order_id ON shipments(order_id);
CREATE INDEX idx_shipments_address_id ON shipments(address_id);
GO

-- ===========================================================================
-- 12. refunds (200 rows)
-- ===========================================================================
CREATE TABLE refunds (
    id          INT IDENTITY(1,1) PRIMARY KEY,
    payment_id  INT NOT NULL REFERENCES payments(id),
    amount      DECIMAL(10,2) NOT NULL,
    reason      VARCHAR(MAX),
    refunded_at DATETIME2
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 200
)
INSERT INTO refunds (payment_id, amount, reason, refunded_at)
SELECT
    (n % 1800) + 1,
    ROUND(5 + (n * 3.3 % 100), 2),
    CASE n % 4
        WHEN 0 THEN 'Defective product'
        WHEN 1 THEN 'Wrong item shipped'
        WHEN 2 THEN 'Customer changed mind'
        WHEN 3 THEN NULL
    END,
    DATEADD(HOUR, n * 3, '2024-04-01')
FROM nums
OPTION (MAXRECURSION 200);

CREATE INDEX idx_refunds_payment_id ON refunds(payment_id);
GO

-- ===========================================================================
-- 13. reviews (800 rows)
-- ===========================================================================
CREATE TABLE reviews (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    user_id    INT NOT NULL REFERENCES users(id),
    product_id INT NOT NULL REFERENCES products(id),
    rating     INT NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment    VARCHAR(MAX),
    created_at DATETIME2 NOT NULL DEFAULT GETDATE()
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 800
)
INSERT INTO reviews (user_id, product_id, rating, comment, created_at)
SELECT
    (n % 500) + 1,
    (n % 200) + 1,
    (n % 5) + 1,
    CASE WHEN n % 6 = 0 THEN NULL ELSE 'Review comment #' + CAST(n AS VARCHAR) END,
    DATEADD(HOUR, n, '2024-03-15')
FROM nums
OPTION (MAXRECURSION 800);

CREATE INDEX idx_reviews_user_id ON reviews(user_id);
CREATE INDEX idx_reviews_product_id ON reviews(product_id);
GO

-- ===========================================================================
-- 14. review_votes (2000 rows)
-- ===========================================================================
CREATE TABLE review_votes (
    id        INT IDENTITY(1,1) PRIMARY KEY,
    review_id INT NOT NULL REFERENCES reviews(id),
    user_id   INT NOT NULL REFERENCES users(id),
    vote      SMALLINT NOT NULL CHECK (vote IN (-1, 1))
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 2000
)
INSERT INTO review_votes (review_id, user_id, vote)
SELECT
    (n % 800) + 1,
    ((n * 3) % 500) + 1,
    CASE WHEN n % 3 = 0 THEN -1 ELSE 1 END
FROM nums
OPTION (MAXRECURSION 2000);

CREATE INDEX idx_review_votes_review_id ON review_votes(review_id);
CREATE INDEX idx_review_votes_user_id ON review_votes(user_id);
GO

-- ===========================================================================
-- 15. wishlists (300 rows)
-- ===========================================================================
CREATE TABLE wishlists (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    user_id    INT NOT NULL REFERENCES users(id),
    name       VARCHAR(255) NOT NULL,
    created_at DATETIME2 NOT NULL DEFAULT GETDATE()
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 300
)
INSERT INTO wishlists (user_id, name, created_at)
SELECT
    (n % 500) + 1,
    'Wishlist ' + CAST(n AS VARCHAR),
    DATEADD(HOUR, n * 2, '2024-04-01')
FROM nums
OPTION (MAXRECURSION 300);

CREATE INDEX idx_wishlists_user_id ON wishlists(user_id);
GO

-- ===========================================================================
-- 16. wishlist_items (1000 rows)
-- ===========================================================================
CREATE TABLE wishlist_items (
    id          INT IDENTITY(1,1) PRIMARY KEY,
    wishlist_id INT NOT NULL REFERENCES wishlists(id),
    product_id  INT NOT NULL REFERENCES products(id),
    added_at    DATETIME2 NOT NULL DEFAULT GETDATE()
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 1000
)
INSERT INTO wishlist_items (wishlist_id, product_id, added_at)
SELECT
    (n % 300) + 1,
    (n % 200) + 1,
    DATEADD(MINUTE, n * 30, '2024-04-05')
FROM nums
OPTION (MAXRECURSION 1000);

CREATE INDEX idx_wishlist_items_wishlist_id ON wishlist_items(wishlist_id);
CREATE INDEX idx_wishlist_items_product_id ON wishlist_items(product_id);
GO

-- ===========================================================================
-- 17. audit_log (5000 rows)
--     NO FK constraint on user_id — intentional
--     NO INDEX on user_id — intentional
--     20 rows reference nonexistent users (99990..99999)
-- ===========================================================================
CREATE TABLE audit_log (
    id          INT IDENTITY(1,1) PRIMARY KEY,
    user_id     INT,
    action      VARCHAR(100) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id   INT,
    details     VARCHAR(MAX),
    created_at  DATETIME2 NOT NULL DEFAULT GETDATE()
);
GO

-- Insert 2500 rows (first batch)
;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 2500
)
INSERT INTO audit_log (user_id, action, entity_type, entity_id, details, created_at)
SELECT
    (n % 500) + 1,
    CASE n % 6
        WHEN 0 THEN 'create' WHEN 1 THEN 'update' WHEN 2 THEN 'delete'
        WHEN 3 THEN 'view' WHEN 4 THEN 'login' WHEN 5 THEN 'logout'
    END,
    CASE n % 5
        WHEN 0 THEN 'order' WHEN 1 THEN 'product' WHEN 2 THEN 'user'
        WHEN 3 THEN 'payment' WHEN 4 THEN 'review'
    END,
    n,
    '{"ip":"192.168.' + CAST(n % 256 AS VARCHAR) + '.' + CAST(n * 3 % 256 AS VARCHAR) + '"}',
    DATEADD(MINUTE, n * 6, '2024-01-01')
FROM nums
OPTION (MAXRECURSION 2500);

-- Insert remaining 2480 rows (second batch)
;WITH nums AS (
    SELECT 2501 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 4980
)
INSERT INTO audit_log (user_id, action, entity_type, entity_id, details, created_at)
SELECT
    (n % 500) + 1,
    CASE n % 6
        WHEN 0 THEN 'create' WHEN 1 THEN 'update' WHEN 2 THEN 'delete'
        WHEN 3 THEN 'view' WHEN 4 THEN 'login' WHEN 5 THEN 'logout'
    END,
    CASE n % 5
        WHEN 0 THEN 'order' WHEN 1 THEN 'product' WHEN 2 THEN 'user'
        WHEN 3 THEN 'payment' WHEN 4 THEN 'review'
    END,
    n,
    '{"ip":"192.168.' + CAST(n % 256 AS VARCHAR) + '.' + CAST(n * 3 % 256 AS VARCHAR) + '"}',
    DATEADD(MINUTE, n * 6, '2024-01-01')
FROM nums
OPTION (MAXRECURSION 2500);

-- Insert 20 orphaned rows referencing nonexistent users
;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 20
)
INSERT INTO audit_log (user_id, action, entity_type, entity_id, details, created_at)
SELECT
    99990 + (n % 10),
    'login',
    'user',
    99990 + (n % 10),
    '{"ip":"10.0.0.' + CAST(n AS VARCHAR) + '"}',
    DATEADD(HOUR, n, '2024-06-15')
FROM nums
OPTION (MAXRECURSION 20);
GO

-- ===========================================================================
-- 18. settings (50 rows) — NO INDEXES beyond PK (intentional)
-- ===========================================================================
CREATE TABLE settings (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    [key]      VARCHAR(255) UNIQUE NOT NULL,
    value      VARCHAR(MAX) NOT NULL,
    updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 50
),
parts AS (
    SELECT n,
        CASE ((n - 1) / 5) % 10
            WHEN 0 THEN 'site' WHEN 1 THEN 'email' WHEN 2 THEN 'payment'
            WHEN 3 THEN 'shipping' WHEN 4 THEN 'tax' WHEN 5 THEN 'seo'
            WHEN 6 THEN 'analytics' WHEN 7 THEN 'cache' WHEN 8 THEN 'security'
            WHEN 9 THEN 'feature'
        END AS section,
        CASE n % 5
            WHEN 0 THEN 'enabled' WHEN 1 THEN 'timeout' WHEN 2 THEN 'limit'
            WHEN 3 THEN 'url' WHEN 4 THEN 'key'
        END AS prop
    FROM nums
)
INSERT INTO settings ([key], value, updated_at)
SELECT
    'setting.' + section + '.' + prop,
    CASE n % 3
        WHEN 0 THEN 'true'
        WHEN 1 THEN CAST(n * 42 % 1000 AS VARCHAR)
        WHEN 2 THEN 'https://api.example.com/v' + CAST(n % 3 + 1 AS VARCHAR)
    END,
    DATEADD(HOUR, n * 6, '2024-05-01')
FROM parts
OPTION (MAXRECURSION 50);
GO

-- ===========================================================================
-- 19. notifications (3000 rows)
--     user_id has FK but NO INDEX — intentional
-- ===========================================================================
CREATE TABLE notifications (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    user_id    INT REFERENCES users(id),
    type       VARCHAR(50) NOT NULL,
    message    VARCHAR(MAX) NOT NULL,
    [read]     BIT DEFAULT 0,
    created_at DATETIME2 NOT NULL DEFAULT GETDATE()
);
GO

-- Insert in two batches
;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 1500
)
INSERT INTO notifications (user_id, type, message, [read], created_at)
SELECT
    (n % 500) + 1,
    CASE n % 6
        WHEN 0 THEN 'order_update' WHEN 1 THEN 'promotion' WHEN 2 THEN 'system'
        WHEN 3 THEN 'review_reply' WHEN 4 THEN 'shipment' WHEN 5 THEN 'payment'
    END,
    'Notification message #' + CAST(n AS VARCHAR),
    CASE WHEN n % 4 = 0 THEN 1 ELSE 0 END,
    DATEADD(MINUTE, n * 10, '2024-03-01')
FROM nums
OPTION (MAXRECURSION 1500);

;WITH nums AS (
    SELECT 1501 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 3000
)
INSERT INTO notifications (user_id, type, message, [read], created_at)
SELECT
    (n % 500) + 1,
    CASE n % 6
        WHEN 0 THEN 'order_update' WHEN 1 THEN 'promotion' WHEN 2 THEN 'system'
        WHEN 3 THEN 'review_reply' WHEN 4 THEN 'shipment' WHEN 5 THEN 'payment'
    END,
    'Notification message #' + CAST(n AS VARCHAR),
    CASE WHEN n % 4 = 0 THEN 1 ELSE 0 END,
    DATEADD(MINUTE, n * 10, '2024-03-01')
FROM nums
OPTION (MAXRECURSION 1500);
GO

-- ===========================================================================
-- 20. sessions (1000 rows)
-- ===========================================================================
CREATE TABLE sessions (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    user_id    INT NOT NULL REFERENCES users(id),
    token      VARCHAR(255) UNIQUE NOT NULL,
    ip_address VARCHAR(45),
    expires_at DATETIME2 NOT NULL,
    created_at DATETIME2 NOT NULL DEFAULT GETDATE()
);
GO

;WITH nums AS (
    SELECT 1 AS n UNION ALL SELECT n+1 FROM nums WHERE n < 1000
)
INSERT INTO sessions (user_id, token, ip_address, expires_at, created_at)
SELECT
    (n % 500) + 1,
    'tok_' + CONVERT(VARCHAR(32), HASHBYTES('MD5', CAST(n AS VARCHAR) + 'salt'), 2),
    '192.168.' + CAST(n % 256 AS VARCHAR) + '.' + CAST(n * 7 % 256 AS VARCHAR),
    DATEADD(MINUTE, n * 30, '2024-07-01'),
    DATEADD(MINUTE, n * 30, '2024-06-01')
FROM nums
OPTION (MAXRECURSION 1000);

CREATE INDEX idx_sessions_user_id ON sessions(user_id);
GO

PRINT 'Seed data loaded successfully.';
GO
