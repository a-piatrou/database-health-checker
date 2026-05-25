-- dbtest seed data for PostgreSQL
-- Creates a realistic schema with intentional issues for health check testing:
-- 1. FK violation: orders.user_id=999 references nonexistent user
-- 2. Unindexed FK: orders.user_id has no index (index-coverage should flag)
-- 3. NOT NULL candidate: users.bio is nullable but has 0 NULLs
-- 4. NULL-containing column: products.description has NULLs (should NOT be flagged)

CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  email VARCHAR(255) UNIQUE NOT NULL,
  name VARCHAR(255) NOT NULL,
  bio TEXT,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE TABLE categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL
);

CREATE TABLE products (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  category_id INTEGER REFERENCES categories(id),
  price NUMERIC(10,2) NOT NULL,
  description TEXT
);

CREATE INDEX idx_products_category_id ON products(category_id);

CREATE TABLE orders (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  product_id INTEGER REFERENCES products(id),
  quantity INTEGER NOT NULL DEFAULT 1,
  status VARCHAR(50) DEFAULT 'pending',
  ordered_at TIMESTAMP DEFAULT NOW()
);

-- Intentionally NO index on orders.user_id (index-coverage should flag this)
CREATE INDEX idx_orders_product_id ON orders(product_id);

CREATE TABLE reviews (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  product_id INTEGER REFERENCES products(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT
);

CREATE INDEX idx_reviews_user_id ON reviews(user_id);
CREATE INDEX idx_reviews_product_id ON reviews(product_id);

-- Seed data
INSERT INTO users (email, name, bio) VALUES
  ('alice@example.com', 'Alice Johnson', 'Software engineer'),
  ('bob@example.com', 'Bob Smith', 'Product designer'),
  ('carol@example.com', 'Carol Williams', 'Data scientist'),
  ('dave@example.com', 'Dave Brown', 'DevOps engineer'),
  ('eve@example.com', 'Eve Davis', 'QA lead');

INSERT INTO categories (name) VALUES
  ('Electronics'),
  ('Books'),
  ('Clothing'),
  ('Home & Garden');

INSERT INTO products (name, category_id, price, description) VALUES
  ('Laptop Pro', 1, 1299.99, 'High-performance laptop'),
  ('Wireless Mouse', 1, 29.99, NULL),
  ('TypeScript Handbook', 2, 39.99, 'Complete guide to TypeScript'),
  ('Cotton T-Shirt', 3, 19.99, NULL),
  ('Garden Tools Set', 4, 49.99, 'Essential garden tools');

INSERT INTO orders (user_id, product_id, quantity, status) VALUES
  (1, 1, 1, 'completed'),
  (2, 3, 2, 'completed'),
  (3, 2, 1, 'shipped'),
  (1, 5, 1, 'pending'),
  (4, 4, 3, 'completed'),
  (5, 1, 1, 'shipped');

-- Intentional orphan: user_id=999 does not exist (FK violation test)
INSERT INTO orders (user_id, product_id, quantity, status) VALUES
  (999, 1, 1, 'pending');

INSERT INTO reviews (user_id, product_id, rating, comment) VALUES
  (1, 1, 5, 'Excellent laptop!'),
  (2, 3, 4, 'Great book, very thorough'),
  (3, 2, 3, NULL),
  (4, 5, 5, 'Perfect for the garden'),
  (5, 4, 4, NULL);
