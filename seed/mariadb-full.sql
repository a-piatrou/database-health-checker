-- =============================================================================
-- dbtest seed data for MySQL 8
-- E-commerce schema: 20 tables, ~21,900 rows total
-- Mirrors the PostgreSQL full schema with MySQL-specific syntax.
--
-- INTENTIONAL ISSUES embedded for health-check testing:
--
-- 1. FK violations (orphaned rows):
--    - 5 orders with user_id = 99999 (no such user)
--    - 3 order_items with product_id = 99999 (no such product)
--    - 20 audit_log rows with nonexistent user_ids (no FK defined)
--
-- 2. Missing indexes on foreign keys:
--    - orders.shipping_address_id  — FK but NO index
--    - notifications.user_id       — FK but NO index
--    - audit_log.user_id           — no FK AND no index
--
-- 3. Nullable columns that never contain NULLs (NOT NULL candidates):
--    - users.phone        — nullable, 0 NULLs across 500 rows
--    - products.sku        — nullable, 0 NULLs across 200 rows
--    - orders.status       — nullable, 0 NULLs across 2000 rows
--
-- 4. Nullable columns that DO contain NULLs (should NOT be flagged):
--    - users.bio           — some NULLs
--    - products.description — some NULLs
--    - reviews.comment      — some NULLs
--
-- 5. Table with zero indexes beyond PK:
--    - settings (only has AUTO_INCREMENT PK)
-- =============================================================================

SET @@max_recursive_iterations = 10000;

-- Drop tables in reverse dependency order if they exist
DROP TABLE IF EXISTS `sessions`;
DROP TABLE IF EXISTS `notifications`;
DROP TABLE IF EXISTS `settings`;
DROP TABLE IF EXISTS `audit_log`;
DROP TABLE IF EXISTS `wishlist_items`;
DROP TABLE IF EXISTS `wishlists`;
DROP TABLE IF EXISTS `review_votes`;
DROP TABLE IF EXISTS `reviews`;
DROP TABLE IF EXISTS `refunds`;
DROP TABLE IF EXISTS `shipments`;
DROP TABLE IF EXISTS `payments`;
DROP TABLE IF EXISTS `order_items`;
DROP TABLE IF EXISTS `orders`;
DROP TABLE IF EXISTS `product_tags`;
DROP TABLE IF EXISTS `product_images`;
DROP TABLE IF EXISTS `products`;
DROP TABLE IF EXISTS `tags`;
DROP TABLE IF EXISTS `categories`;
DROP TABLE IF EXISTS `addresses`;
DROP TABLE IF EXISTS `users`;

-- =============================================================================
-- 1. users (500 rows)
-- =============================================================================
CREATE TABLE `users` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `email` VARCHAR(255) NOT NULL UNIQUE,
  `name` VARCHAR(255) NOT NULL,
  `phone` VARCHAR(20) DEFAULT NULL,
  `bio` TEXT DEFAULT NULL,
  `status` VARCHAR(20) NOT NULL DEFAULT 'active',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT INTO `users` (`email`, `name`, `phone`, `bio`, `status`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 500
)
SELECT
  CONCAT('user', n, '@example.com'),
  CONCAT('User ', n),
  CONCAT('+1-555-', LPAD(n, 4, '0')),
  CASE WHEN n % 7 = 0 THEN NULL ELSE CONCAT('Bio for user ', n) END,
  ELT(1 + (n % 4), 'active', 'active', 'active', 'inactive'),
  DATE_SUB(NOW(), INTERVAL n * 2 HOUR)
FROM nums;

-- =============================================================================
-- 2. addresses (400 rows)
-- =============================================================================
CREATE TABLE `addresses` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `line1` VARCHAR(255) NOT NULL,
  `line2` VARCHAR(255) DEFAULT NULL,
  `city` VARCHAR(100) NOT NULL,
  `state` VARCHAR(100) NOT NULL,
  `postal_code` VARCHAR(20) NOT NULL,
  `country` VARCHAR(100) NOT NULL DEFAULT 'US',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_addresses_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_addresses_user_id` ON `addresses`(`user_id`);

INSERT INTO `addresses` (`user_id`, `line1`, `city`, `state`, `postal_code`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 400
)
SELECT
  1 + (n % 500),
  CONCAT(n, ' Main St'),
  ELT(1 + (n % 5), 'New York', 'Los Angeles', 'Chicago', 'Houston', 'Phoenix'),
  ELT(1 + (n % 5), 'NY', 'CA', 'IL', 'TX', 'AZ'),
  LPAD(10000 + n, 5, '0')
FROM nums;

-- =============================================================================
-- 3. categories (20 rows) — parent_id self-referencing FK
-- =============================================================================
CREATE TABLE `categories` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(100) NOT NULL,
  `parent_id` INT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_categories_parent` FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_categories_parent_id` ON `categories`(`parent_id`);

-- Insert top-level categories first (no parent)
INSERT INTO `categories` (`name`, `parent_id`) VALUES
  ('Electronics', NULL),
  ('Books', NULL),
  ('Clothing', NULL),
  ('Home & Garden', NULL),
  ('Sports', NULL),
  ('Toys', NULL),
  ('Automotive', NULL),
  ('Health', NULL),
  ('Music', NULL),
  ('Food', NULL);

-- Insert subcategories referencing parents
INSERT INTO `categories` (`name`, `parent_id`) VALUES
  ('Laptops', 1),
  ('Phones', 1),
  ('Fiction', 2),
  ('Non-Fiction', 2),
  ('Men', 3),
  ('Women', 3),
  ('Kitchen', 4),
  ('Garden Tools', 4),
  ('Team Sports', 5),
  ('Outdoor', 5);

-- =============================================================================
-- 4. tags (50 rows)
-- =============================================================================
CREATE TABLE `tags` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(100) NOT NULL UNIQUE,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

INSERT INTO `tags` (`name`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 50
)
SELECT CONCAT('tag-', n) FROM nums;

-- =============================================================================
-- 5. products (200 rows)
-- =============================================================================
CREATE TABLE `products` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `name` VARCHAR(255) NOT NULL,
  `category_id` INT NOT NULL,
  `created_by` INT NOT NULL,
  `sku` VARCHAR(50) DEFAULT NULL,
  `description` TEXT DEFAULT NULL,
  `price` DECIMAL(10,2) NOT NULL,
  `stock` INT NOT NULL DEFAULT 0,
  `status` VARCHAR(20) NOT NULL DEFAULT 'active',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_products_category` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`),
  CONSTRAINT `fk_products_created_by` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_products_category_id` ON `products`(`category_id`);
CREATE INDEX `idx_products_created_by` ON `products`(`created_by`);

INSERT INTO `products` (`name`, `category_id`, `created_by`, `sku`, `description`, `price`, `stock`, `status`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 200
)
SELECT
  CONCAT('Product ', n),
  1 + (n % 20),
  1 + (n % 500),
  CONCAT('SKU-', LPAD(n, 5, '0')),
  CASE WHEN n % 5 = 0 THEN NULL ELSE CONCAT('Description for product ', n) END,
  ROUND(9.99 + (n % 200) * 5.0, 2),
  n * 3,
  ELT(1 + (n % 3), 'active', 'active', 'discontinued'),
  DATE_SUB(NOW(), INTERVAL n * 4 HOUR)
FROM nums;

-- =============================================================================
-- 6. product_images (600 rows)
-- =============================================================================
CREATE TABLE `product_images` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `product_id` INT NOT NULL,
  `url` VARCHAR(500) NOT NULL,
  `sort_order` INT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_product_images_product` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_product_images_product_id` ON `product_images`(`product_id`);

INSERT INTO `product_images` (`product_id`, `url`, `sort_order`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 600
)
SELECT
  1 + (n % 200),
  CONCAT('https://cdn.example.com/images/product-', 1 + (n % 200), '-', n, '.jpg'),
  n % 5
FROM nums;

-- =============================================================================
-- 7. product_tags (800 rows) — composite PK
-- =============================================================================
CREATE TABLE `product_tags` (
  `product_id` INT NOT NULL,
  `tag_id` INT NOT NULL,
  PRIMARY KEY (`product_id`, `tag_id`),
  CONSTRAINT `fk_product_tags_product` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`),
  CONSTRAINT `fk_product_tags_tag` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_product_tags_tag_id` ON `product_tags`(`tag_id`);

INSERT IGNORE INTO `product_tags` (`product_id`, `tag_id`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 800
)
SELECT
  1 + (n % 200),
  1 + (n % 50)
FROM nums;

-- =============================================================================
-- 8. orders (2000 rows) — shipping_address_id FK with NO INDEX (intentional)
-- =============================================================================
CREATE TABLE `orders` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `shipping_address_id` INT NOT NULL,
  `status` VARCHAR(50) DEFAULT NULL,
  `total` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `notes` TEXT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `fk_orders_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`),
  CONSTRAINT `fk_orders_shipping_address` FOREIGN KEY (`shipping_address_id`) REFERENCES `addresses`(`id`)
  -- NOTE: intentionally NO index on shipping_address_id
) ENGINE=InnoDB;

CREATE INDEX `idx_orders_user_id` ON `orders`(`user_id`);
-- Intentionally NO index on orders.shipping_address_id

INSERT INTO `orders` (`user_id`, `shipping_address_id`, `status`, `total`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 2000
)
SELECT
  1 + (n % 500),
  1 + (n % 400),
  ELT(1 + (n % 5), 'pending', 'confirmed', 'shipped', 'delivered', 'completed'),
  ROUND(19.99 + (n % 300) * 3.33, 2),
  DATE_SUB(NOW(), INTERVAL n HOUR)
FROM nums;

-- =============================================================================
-- 9. order_items (5000 rows)
-- =============================================================================
CREATE TABLE `order_items` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `order_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `quantity` INT NOT NULL DEFAULT 1,
  `unit_price` DECIMAL(10,2) NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_order_items_order` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`),
  CONSTRAINT `fk_order_items_product` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_order_items_order_id` ON `order_items`(`order_id`);
CREATE INDEX `idx_order_items_product_id` ON `order_items`(`product_id`);

INSERT INTO `order_items` (`order_id`, `product_id`, `quantity`, `unit_price`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 5000
)
SELECT
  1 + (n % 2000),
  1 + (n % 200),
  1 + (n % 5),
  ROUND(9.99 + (n % 100) * 2.5, 2)
FROM nums;

-- =============================================================================
-- 10. payments (1800 rows)
-- =============================================================================
CREATE TABLE `payments` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `order_id` INT NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `method` VARCHAR(50) NOT NULL,
  `status` VARCHAR(50) NOT NULL DEFAULT 'pending',
  `transaction_id` VARCHAR(100) DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_payments_order` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_payments_order_id` ON `payments`(`order_id`);

INSERT INTO `payments` (`order_id`, `amount`, `method`, `status`, `transaction_id`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 1800
)
SELECT
  1 + (n % 2000),
  ROUND(19.99 + (n % 500) * 2.0, 2),
  ELT(1 + (n % 4), 'credit_card', 'debit_card', 'paypal', 'bank_transfer'),
  ELT(1 + (n % 3), 'completed', 'completed', 'pending'),
  CONCAT('txn_', LPAD(n, 8, '0')),
  DATE_SUB(NOW(), INTERVAL n HOUR)
FROM nums;

-- =============================================================================
-- 11. shipments (1500 rows)
-- =============================================================================
CREATE TABLE `shipments` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `order_id` INT NOT NULL,
  `address_id` INT NOT NULL,
  `carrier` VARCHAR(100) NOT NULL,
  `tracking_number` VARCHAR(100) DEFAULT NULL,
  `status` VARCHAR(50) NOT NULL DEFAULT 'pending',
  `shipped_at` DATETIME DEFAULT NULL,
  `delivered_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_shipments_order` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`),
  CONSTRAINT `fk_shipments_address` FOREIGN KEY (`address_id`) REFERENCES `addresses`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_shipments_order_id` ON `shipments`(`order_id`);
CREATE INDEX `idx_shipments_address_id` ON `shipments`(`address_id`);

INSERT INTO `shipments` (`order_id`, `address_id`, `carrier`, `tracking_number`, `status`, `shipped_at`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 1500
)
SELECT
  1 + (n % 2000),
  1 + (n % 400),
  ELT(1 + (n % 4), 'UPS', 'FedEx', 'USPS', 'DHL'),
  CONCAT('TRK', LPAD(n, 10, '0')),
  ELT(1 + (n % 4), 'pending', 'in_transit', 'delivered', 'delivered'),
  CASE WHEN n % 4 != 0 THEN DATE_SUB(NOW(), INTERVAL (n - 50) HOUR) ELSE NULL END,
  DATE_SUB(NOW(), INTERVAL n HOUR)
FROM nums;

-- =============================================================================
-- 12. refunds (200 rows)
-- =============================================================================
CREATE TABLE `refunds` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `payment_id` INT NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL,
  `reason` TEXT DEFAULT NULL,
  `status` VARCHAR(50) NOT NULL DEFAULT 'pending',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_refunds_payment` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_refunds_payment_id` ON `refunds`(`payment_id`);

INSERT INTO `refunds` (`payment_id`, `amount`, `reason`, `status`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 200
)
SELECT
  1 + (n % 1800),
  ROUND(5.00 + (n % 100) * 1.5, 2),
  ELT(1 + (n % 4), 'Defective item', 'Wrong size', 'Changed mind', 'Late delivery'),
  ELT(1 + (n % 3), 'approved', 'approved', 'pending'),
  DATE_SUB(NOW(), INTERVAL n * 3 HOUR)
FROM nums;

-- =============================================================================
-- 13. reviews (800 rows)
-- =============================================================================
CREATE TABLE `reviews` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `rating` INT NOT NULL,
  `comment` TEXT DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_reviews_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`),
  CONSTRAINT `fk_reviews_product` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`),
  CONSTRAINT `chk_reviews_rating` CHECK (`rating` BETWEEN 1 AND 5)
) ENGINE=InnoDB;

CREATE INDEX `idx_reviews_user_id` ON `reviews`(`user_id`);
CREATE INDEX `idx_reviews_product_id` ON `reviews`(`product_id`);

INSERT INTO `reviews` (`user_id`, `product_id`, `rating`, `comment`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 800
)
SELECT
  1 + (n % 500),
  1 + (n % 200),
  1 + (n % 5),
  CASE WHEN n % 4 = 0 THEN NULL ELSE CONCAT('Review comment #', n) END,
  DATE_SUB(NOW(), INTERVAL n * 2 HOUR)
FROM nums;

-- =============================================================================
-- 14. review_votes (2000 rows)
-- =============================================================================
CREATE TABLE `review_votes` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `review_id` INT NOT NULL,
  `user_id` INT NOT NULL,
  `vote` TINYINT NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_review_votes_review` FOREIGN KEY (`review_id`) REFERENCES `reviews`(`id`),
  CONSTRAINT `fk_review_votes_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`),
  CONSTRAINT `chk_review_votes_vote` CHECK (`vote` IN (-1, 1))
) ENGINE=InnoDB;

CREATE INDEX `idx_review_votes_review_id` ON `review_votes`(`review_id`);
CREATE INDEX `idx_review_votes_user_id` ON `review_votes`(`user_id`);

INSERT INTO `review_votes` (`review_id`, `user_id`, `vote`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 2000
)
SELECT
  1 + (n % 800),
  1 + (n % 500),
  CASE WHEN n % 3 = 0 THEN -1 ELSE 1 END,
  DATE_SUB(NOW(), INTERVAL n HOUR)
FROM nums;

-- =============================================================================
-- 15. wishlists (300 rows)
-- =============================================================================
CREATE TABLE `wishlists` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `name` VARCHAR(255) NOT NULL DEFAULT 'My Wishlist',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_wishlists_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_wishlists_user_id` ON `wishlists`(`user_id`);

INSERT INTO `wishlists` (`user_id`, `name`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 300
)
SELECT
  1 + (n % 500),
  CONCAT('Wishlist ', n),
  DATE_SUB(NOW(), INTERVAL n * 3 HOUR)
FROM nums;

-- =============================================================================
-- 16. wishlist_items (1000 rows)
-- =============================================================================
CREATE TABLE `wishlist_items` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `wishlist_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_wishlist_items_wishlist` FOREIGN KEY (`wishlist_id`) REFERENCES `wishlists`(`id`),
  CONSTRAINT `fk_wishlist_items_product` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_wishlist_items_wishlist_id` ON `wishlist_items`(`wishlist_id`);
CREATE INDEX `idx_wishlist_items_product_id` ON `wishlist_items`(`product_id`);

INSERT INTO `wishlist_items` (`wishlist_id`, `product_id`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 1000
)
SELECT
  1 + (n % 300),
  1 + (n % 200),
  DATE_SUB(NOW(), INTERVAL n * 2 HOUR)
FROM nums;

-- =============================================================================
-- 17. audit_log (5000 rows) — NO FK on user_id, NO INDEX (intentional)
-- =============================================================================
CREATE TABLE `audit_log` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `action` VARCHAR(100) NOT NULL,
  `entity_type` VARCHAR(100) NOT NULL,
  `entity_id` INT NOT NULL,
  `details` JSON DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  -- NOTE: intentionally NO FK on user_id
  -- NOTE: intentionally NO index on user_id
) ENGINE=InnoDB;

INSERT INTO `audit_log` (`user_id`, `action`, `entity_type`, `entity_id`, `details`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 5000
)
SELECT
  1 + (n % 500),
  ELT(1 + (n % 5), 'create', 'update', 'delete', 'view', 'export'),
  ELT(1 + (n % 4), 'order', 'product', 'user', 'payment'),
  1 + (n % 2000),
  JSON_OBJECT('ip', CONCAT('192.168.1.', 1 + (n % 254)), 'ua', CONCAT('agent-', n % 10)),
  DATE_SUB(NOW(), INTERVAL n * 10 MINUTE)
FROM nums;

-- Overwrite some audit_log rows with orphaned user_ids (nonexistent users)
UPDATE `audit_log` SET `user_id` = 90001 WHERE `id` BETWEEN 1 AND 5;
UPDATE `audit_log` SET `user_id` = 90002 WHERE `id` BETWEEN 6 AND 10;
UPDATE `audit_log` SET `user_id` = 90003 WHERE `id` BETWEEN 11 AND 15;
UPDATE `audit_log` SET `user_id` = 90004 WHERE `id` BETWEEN 16 AND 20;

-- =============================================================================
-- 18. settings (50 rows) — NO indexes beyond PK (intentional)
-- =============================================================================
CREATE TABLE `settings` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `key_name` VARCHAR(255) NOT NULL,
  `value` TEXT NOT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  -- NOTE: intentionally NO additional indexes
) ENGINE=InnoDB;

INSERT INTO `settings` (`key_name`, `value`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 50
)
SELECT
  CONCAT('setting_', n),
  CONCAT('value_', n)
FROM nums;

-- =============================================================================
-- 19. notifications (3000 rows) — user_id FK with NO INDEX (intentional)
-- =============================================================================
CREATE TABLE `notifications` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `type` VARCHAR(50) NOT NULL,
  `title` VARCHAR(255) NOT NULL,
  `body` TEXT DEFAULT NULL,
  `read_at` DATETIME DEFAULT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_notifications_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`)
  -- NOTE: intentionally NO index on user_id
) ENGINE=InnoDB;

INSERT INTO `notifications` (`user_id`, `type`, `title`, `body`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 3000
)
SELECT
  1 + (n % 500),
  ELT(1 + (n % 4), 'order_update', 'promotion', 'system', 'review_reply'),
  CONCAT('Notification ', n),
  CONCAT('Body of notification ', n),
  DATE_SUB(NOW(), INTERVAL n * 5 MINUTE)
FROM nums;

-- =============================================================================
-- 20. sessions (1000 rows)
-- =============================================================================
CREATE TABLE `sessions` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `user_id` INT NOT NULL,
  `token` VARCHAR(255) NOT NULL UNIQUE,
  `ip_address` VARCHAR(45) NOT NULL,
  `user_agent` VARCHAR(500) DEFAULT NULL,
  `expires_at` DATETIME NOT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT `fk_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`)
) ENGINE=InnoDB;

CREATE INDEX `idx_sessions_user_id` ON `sessions`(`user_id`);

INSERT INTO `sessions` (`user_id`, `token`, `ip_address`, `user_agent`, `expires_at`, `created_at`)
WITH RECURSIVE nums AS (
  SELECT 1 AS n UNION ALL SELECT n + 1 FROM nums WHERE n < 1000
)
SELECT
  1 + (n % 500),
  CONCAT('sess_', SHA2(CONCAT('session-seed-', n), 256)),
  CONCAT('10.0.', (n % 256), '.', (1 + n % 254)),
  CONCAT('Mozilla/5.0 (Agent ', n % 20, ')'),
  DATE_ADD(NOW(), INTERVAL (n % 72) HOUR),
  DATE_SUB(NOW(), INTERVAL n HOUR)
FROM nums;

-- =============================================================================
-- INTENTIONAL FK VIOLATIONS
-- Temporarily disable FK checks to insert orphaned rows
-- =============================================================================
SET FOREIGN_KEY_CHECKS = 0;

-- 5 orders with user_id = 99999 (nonexistent user)
INSERT INTO `orders` (`user_id`, `shipping_address_id`, `status`, `total`, `created_at`)
VALUES
  (99999, 1, 'pending',  49.99, NOW()),
  (99999, 2, 'pending',  79.99, NOW()),
  (99999, 3, 'shipped', 129.99, NOW()),
  (99999, 4, 'pending',  24.99, NOW()),
  (99999, 5, 'pending',  99.99, NOW());

-- 3 order_items with product_id = 99999 (nonexistent product)
INSERT INTO `order_items` (`order_id`, `product_id`, `quantity`, `unit_price`)
VALUES
  (1, 99999, 2, 19.99),
  (2, 99999, 1, 39.99),
  (3, 99999, 3, 14.99);

SET FOREIGN_KEY_CHECKS = 1;

-- =============================================================================
-- Done. Summary:
--   users:          500 rows
--   addresses:      400 rows
--   categories:      20 rows
--   tags:            50 rows
--   products:       200 rows
--   product_images: 600 rows
--   product_tags:  ~800 rows (INSERT IGNORE deduplicates)
--   orders:        2005 rows (2000 + 5 orphaned)
--   order_items:   5003 rows (5000 + 3 orphaned)
--   payments:      1800 rows
--   shipments:     1500 rows
--   refunds:        200 rows
--   reviews:        800 rows
--   review_votes:  2000 rows
--   wishlists:      300 rows
--   wishlist_items:1000 rows
--   audit_log:     5000 rows (20 with orphaned user_ids)
--   settings:        50 rows
--   notifications: 3000 rows
--   sessions:      1000 rows
-- =============================================================================
