# Seed Data Documentation

## Overview

This directory contains database seed scripts for testing the dbtest CLI tool. Each script creates a production-like e-commerce schema with 20 tables and thousands of rows, including **intentional issues** that the health check skills should detect.

## Files

| File                  | Database             | Description                           |
| --------------------- | -------------------- | ------------------------------------- |
| `postgres-full.sql`   | PostgreSQL 15        | Full seed with generate_series        |
| `mysql-full.sql`      | MySQL 8 / MariaDB 11 | Full seed with recursive CTEs         |
| `sqlite-full.sql`     | SQLite 3             | Full seed with recursive CTEs         |
| `mongo-init.js`       | MongoDB 7            | JavaScript seed for docker-entrypoint |
| `postgres.sql`        | PostgreSQL           | Minimal seed (5 tables, ~30 rows)     |
| `mysql.sql`           | MySQL                | Minimal seed (5 tables, ~30 rows)     |
| `sqlite.sql`          | SQLite               | Minimal seed (5 tables, ~30 rows)     |
| `baseline-drift.json` | Any                  | Intentionally drifted schema baseline |

## Schema (20 Tables)

### Core Entities

- **users** (500 rows) — email, name, phone, bio, status
- **addresses** (400 rows) — street, city, state, country, zip
- **categories** (20 rows) — hierarchical with parent_id self-reference
- **tags** (50 rows) — product tags
- **products** (200 rows) — name, price, SKU, description, weight
- **product_images** (600 rows) — image URLs per product
- **product_tags** (800 rows) — many-to-many junction table

### Order Management

- **orders** (2000 rows) — user orders with shipping address
- **order_items** (5000 rows) — line items per order
- **payments** (1800 rows) — payment records
- **shipments** (1500 rows) — shipping tracking
- **refunds** (200 rows) — refund records

### Engagement

- **reviews** (800 rows) — product reviews with ratings
- **review_votes** (2000 rows) — upvote/downvote on reviews
- **wishlists** (300 rows) — user wishlists
- **wishlist_items** (1000 rows) — products in wishlists

### System

- **audit_log** (5000 rows) — activity tracking
- **settings** (50 rows) — key-value configuration
- **notifications** (3000 rows) — user notifications
- **sessions** (1000 rows) — active sessions

## Intentional Issues

These issues are embedded in the seed data for health check testing:

### FK Violations (`fk-violations` skill)

| Location                 | Count   | Description                            |
| ------------------------ | ------- | -------------------------------------- |
| `orders.user_id`         | 5 rows  | user_id=99999, nonexistent user        |
| `order_items.product_id` | 3 rows  | product_id=99999, nonexistent product  |
| `audit_log.user_id`      | 20 rows | user_id=99990-99999, nonexistent users |

### Missing Indexes (`index-coverage` skill)

| Column                       | Issue                                        |
| ---------------------------- | -------------------------------------------- |
| `orders.shipping_address_id` | FK column with no index                      |
| `notifications.user_id`      | FK column with no index                      |
| `audit_log.user_id`          | Column with no index (also no FK constraint) |
| `settings` table             | No indexes beyond primary key                |

### NOT NULL Candidates (`nullable-audit` skill)

| Column          | Issue                               |
| --------------- | ----------------------------------- |
| `users.phone`   | Nullable, but every row has a value |
| `products.sku`  | Nullable, but every row has a value |
| `orders.status` | Nullable, but every row has a value |

### Columns With Real NULLs (should NOT be flagged)

| Column                 | NULL %                     |
| ---------------------- | -------------------------- |
| `users.bio`            | ~14% NULLs (every 7th row) |
| `products.description` | ~20% NULLs (every 5th row) |
| `reviews.comment`      | ~25% NULLs (every 4th row) |

### Schema Drift (`schema-integrity` skill)

The `baseline-drift.json` file contains intentional differences from the actual schema:

- **Extra column**: `users.last_login` exists in baseline but not in actual schema
- **Extra index**: `idx_orders_shipping_address_id` exists in baseline but not in actual DB
- **Missing table**: `deleted_table_for_drift` exists in baseline but not in actual DB

## Usage

### With Docker Compose (PostgreSQL, MySQL, MariaDB, MongoDB)

```bash
docker compose up -d --wait
```

The seed scripts are automatically loaded via Docker's `docker-entrypoint-initdb.d` mechanism on first container startup.

### With SQLite

```bash
# macOS/Linux
bash scripts/setup-sqlite.sh

# Windows (PowerShell)
powershell -File scripts/setup-sqlite.ps1
```

### Resetting Data

```bash
# Remove all containers and volumes, then recreate
npm run db:reset
```
