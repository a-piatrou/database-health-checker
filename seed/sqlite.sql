-- dbtest seed data for SQLite
-- Same schema/data adapted for SQLite syntax

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  bio TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL
);

CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id),
  price REAL NOT NULL,
  description TEXT
);

CREATE INDEX idx_products_category_id ON products(category_id);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  product_id INTEGER REFERENCES products(id),
  quantity INTEGER NOT NULL DEFAULT 1,
  status TEXT DEFAULT 'pending',
  ordered_at TEXT DEFAULT (datetime('now'))
);

-- Intentionally NO index on orders.user_id
CREATE INDEX idx_orders_product_id ON orders(product_id);

CREATE TABLE reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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

-- Intentional orphan: user_id=999 does not exist
INSERT INTO orders (user_id, product_id, quantity, status) VALUES
  (999, 1, 1, 'pending');

INSERT INTO reviews (user_id, product_id, rating, comment) VALUES
  (1, 1, 5, 'Excellent laptop!'),
  (2, 3, 4, 'Great book, very thorough'),
  (3, 2, 3, NULL),
  (4, 5, 5, 'Perfect for the garden'),
  (5, 4, 4, NULL);
