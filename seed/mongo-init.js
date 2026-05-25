// MongoDB seed script for dbtest
// ================================
// Creates a production-like e-commerce database with intentional issues.
//
// Embedded issues for health check testing:
// 1. Orphaned references: orders with userId referencing nonexistent users
// 2. Missing indexes on frequently queried fields
// 3. Inconsistent data patterns
//
// This script runs automatically via docker-entrypoint-initdb.d

const db = db.getSiblingDB('testdb')

// ---------------------
// Helper functions
// ---------------------
function randomElement(arr) {
  return arr[Math.floor(Math.random() * arr.length)]
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function pastDate(hoursAgo) {
  return new Date(Date.now() - hoursAgo * 3600000)
}

// ---------------------
// Users (500)
// ---------------------
const users = []
for (let i = 1; i <= 500; i++) {
  users.push({
    _id: i,
    email: `user${i}@example.com`,
    name: `User ${i}`,
    phone: `+1-555-${String(i).padStart(4, '0')}`,
    bio: i % 7 === 0 ? null : `Bio for user ${i}`,
    status: i % 4 === 0 ? 'inactive' : 'active',
    createdAt: pastDate(i * 2),
  })
}
db.users.insertMany(users)
db.users.createIndex({ email: 1 }, { unique: true })
print(`Inserted ${users.length} users`)

// ---------------------
// Addresses (400)
// ---------------------
const addresses = []
const cities = ['New York', 'Los Angeles', 'Chicago', 'Houston', 'Phoenix', 'Philadelphia', 'San Antonio', 'San Diego']
const states = ['NY', 'CA', 'IL', 'TX', 'AZ', 'PA', 'TX', 'CA']
for (let i = 1; i <= 400; i++) {
  const cityIdx = i % cities.length
  addresses.push({
    _id: i,
    userId: (i % 500) + 1,
    street: `${i * 10} Main St`,
    city: cities[cityIdx],
    state: states[cityIdx],
    country: 'US',
    zip: String(10000 + i),
  })
}
db.addresses.insertMany(addresses)
db.addresses.createIndex({ userId: 1 })
print(`Inserted ${addresses.length} addresses`)

// ---------------------
// Categories (20, hierarchical)
// ---------------------
const categoryNames = [
  'Electronics',
  'Computers',
  'Phones',
  'Audio',
  'Cameras',
  'Books',
  'Fiction',
  'Non-Fiction',
  'Technical',
  'Comics',
  'Clothing',
  'Men',
  'Women',
  'Kids',
  'Accessories',
  'Home & Garden',
  'Furniture',
  'Kitchen',
  'Garden',
  'Decor',
]
const categories = []
for (let i = 1; i <= 20; i++) {
  categories.push({
    _id: i,
    name: categoryNames[i - 1],
    parentId: i <= 5 ? null : i <= 10 ? null : i <= 15 ? null : null,
  })
}
// Set parent relationships for subcategories
for (let i = 2; i <= 5; i++) categories[i - 1].parentId = 1 // under Electronics
for (let i = 7; i <= 10; i++) categories[i - 1].parentId = 6 // under Books
for (let i = 12; i <= 15; i++) categories[i - 1].parentId = 11 // under Clothing
for (let i = 17; i <= 20; i++) categories[i - 1].parentId = 16 // under Home & Garden
db.categories.insertMany(categories)
print(`Inserted ${categories.length} categories`)

// ---------------------
// Tags (50)
// ---------------------
const tags = []
const tagPrefixes = [
  'sale',
  'new',
  'popular',
  'featured',
  'clearance',
  'limited',
  'exclusive',
  'trending',
  'bestseller',
  'eco',
]
for (let i = 1; i <= 50; i++) {
  tags.push({
    _id: i,
    name: `${tagPrefixes[i % tagPrefixes.length]}-${i}`,
  })
}
db.tags.insertMany(tags)
db.tags.createIndex({ name: 1 }, { unique: true })
print(`Inserted ${tags.length} tags`)

// ---------------------
// Products (200)
// ---------------------
const products = []
for (let i = 1; i <= 200; i++) {
  products.push({
    _id: i,
    name: `Product ${i}`,
    categoryId: (i % 20) + 1,
    price: parseFloat((9.99 + (i % 100) * 5.5).toFixed(2)),
    sku: `SKU-${String(i).padStart(5, '0')}`,
    description: i % 5 === 0 ? null : `Description for product ${i}`,
    createdBy: (i % 500) + 1,
    weight: parseFloat((0.5 + (i % 50) * 0.3).toFixed(2)),
    createdAt: pastDate(i * 4),
  })
}
db.products.insertMany(products)
db.products.createIndex({ categoryId: 1 })
db.products.createIndex({ createdBy: 1 })
print(`Inserted ${products.length} products`)

// ---------------------
// Product Images (600)
// ---------------------
const productImages = []
for (let i = 1; i <= 600; i++) {
  productImages.push({
    _id: i,
    productId: (i % 200) + 1,
    url: `/images/product-${(i % 200) + 1}-${(i % 3) + 1}.jpg`,
    sortOrder: i % 3,
  })
}
db.product_images.insertMany(productImages)
db.product_images.createIndex({ productId: 1 })
print(`Inserted ${productImages.length} product_images`)

// ---------------------
// Product Tags (800)
// ---------------------
const productTags = []
const ptSet = new Set()
for (let i = 0; i < 800; i++) {
  const pid = (i % 200) + 1
  const tid = (i % 50) + 1
  const key = `${pid}-${tid}`
  if (!ptSet.has(key)) {
    ptSet.add(key)
    productTags.push({ productId: pid, tagId: tid })
  }
}
if (productTags.length > 0) {
  db.product_tags.insertMany(productTags)
}
db.product_tags.createIndex({ productId: 1, tagId: 1 }, { unique: true })
print(`Inserted ${productTags.length} product_tags`)

// ---------------------
// Orders (2000) — includes 5 orphaned (userId=99999)
// ---------------------
const orders = []
const orderStatuses = ['pending', 'processing', 'shipped', 'completed', 'cancelled']
for (let i = 1; i <= 1995; i++) {
  orders.push({
    _id: i,
    userId: (i % 500) + 1,
    shippingAddressId: (i % 400) + 1,
    status: orderStatuses[i % 5],
    total: parseFloat((19.99 + (i % 200) * 3.5).toFixed(2)),
    orderedAt: pastDate(i * 1),
  })
}
// 5 orphaned orders with nonexistent userId
for (let i = 1996; i <= 2000; i++) {
  orders.push({
    _id: i,
    userId: 99999,
    shippingAddressId: 1,
    status: 'pending',
    total: 99.99,
    orderedAt: pastDate(i),
  })
}
db.orders.insertMany(orders)
db.orders.createIndex({ userId: 1 })
// Intentionally NO index on shippingAddressId
print(`Inserted ${orders.length} orders (5 orphaned)`)

// ---------------------
// Order Items (5000) — includes 3 orphaned (productId=99999)
// ---------------------
const orderItems = []
for (let i = 1; i <= 4997; i++) {
  orderItems.push({
    _id: i,
    orderId: (i % 2000) + 1,
    productId: (i % 200) + 1,
    quantity: (i % 5) + 1,
    unitPrice: parseFloat((9.99 + (i % 100) * 2.5).toFixed(2)),
  })
}
for (let i = 4998; i <= 5000; i++) {
  orderItems.push({
    _id: i,
    orderId: 1,
    productId: 99999,
    quantity: 1,
    unitPrice: 9.99,
  })
}
db.order_items.insertMany(orderItems)
db.order_items.createIndex({ orderId: 1 })
db.order_items.createIndex({ productId: 1 })
print(`Inserted ${orderItems.length} order_items (3 orphaned)`)

// ---------------------
// Payments (1800)
// ---------------------
const payments = []
const payMethods = ['credit_card', 'debit_card', 'paypal', 'bank_transfer', 'crypto']
for (let i = 1; i <= 1800; i++) {
  payments.push({
    _id: i,
    orderId: (i % 2000) + 1,
    amount: parseFloat((19.99 + (i % 150) * 3.0).toFixed(2)),
    method: payMethods[i % payMethods.length],
    status: i % 10 === 0 ? 'failed' : 'completed',
    paidAt: pastDate(i * 2),
  })
}
db.payments.insertMany(payments)
db.payments.createIndex({ orderId: 1 })
print(`Inserted ${payments.length} payments`)

// ---------------------
// Shipments (1500)
// ---------------------
const shipments = []
const carriers = ['UPS', 'FedEx', 'USPS', 'DHL', 'Amazon']
for (let i = 1; i <= 1500; i++) {
  shipments.push({
    _id: i,
    orderId: (i % 2000) + 1,
    addressId: (i % 400) + 1,
    carrier: carriers[i % carriers.length],
    trackingNumber: `TRK${String(i).padStart(10, '0')}`,
    shippedAt: pastDate(i * 3),
    deliveredAt: i % 4 === 0 ? null : pastDate(i * 2),
  })
}
db.shipments.insertMany(shipments)
db.shipments.createIndex({ orderId: 1 })
db.shipments.createIndex({ addressId: 1 })
print(`Inserted ${shipments.length} shipments`)

// ---------------------
// Refunds (200)
// ---------------------
const refunds = []
for (let i = 1; i <= 200; i++) {
  refunds.push({
    _id: i,
    paymentId: (i % 1800) + 1,
    amount: parseFloat((5.0 + (i % 50) * 2.0).toFixed(2)),
    reason: i % 3 === 0 ? null : `Refund reason ${i}`,
    refundedAt: pastDate(i * 5),
  })
}
db.refunds.insertMany(refunds)
db.refunds.createIndex({ paymentId: 1 })
print(`Inserted ${refunds.length} refunds`)

// ---------------------
// Reviews (800)
// ---------------------
const reviews = []
for (let i = 1; i <= 800; i++) {
  reviews.push({
    _id: i,
    userId: (i % 500) + 1,
    productId: (i % 200) + 1,
    rating: (i % 5) + 1,
    comment: i % 4 === 0 ? null : `Review comment ${i}`,
    createdAt: pastDate(i * 3),
  })
}
db.reviews.insertMany(reviews)
db.reviews.createIndex({ userId: 1 })
db.reviews.createIndex({ productId: 1 })
print(`Inserted ${reviews.length} reviews`)

// ---------------------
// Review Votes (2000)
// ---------------------
const reviewVotes = []
for (let i = 1; i <= 2000; i++) {
  reviewVotes.push({
    _id: i,
    reviewId: (i % 800) + 1,
    userId: (i % 500) + 1,
    vote: i % 3 === 0 ? -1 : 1,
  })
}
db.review_votes.insertMany(reviewVotes)
db.review_votes.createIndex({ reviewId: 1 })
db.review_votes.createIndex({ userId: 1 })
print(`Inserted ${reviewVotes.length} review_votes`)

// ---------------------
// Wishlists (300)
// ---------------------
const wishlists = []
for (let i = 1; i <= 300; i++) {
  wishlists.push({
    _id: i,
    userId: (i % 500) + 1,
    name: `Wishlist ${i}`,
    createdAt: pastDate(i * 4),
  })
}
db.wishlists.insertMany(wishlists)
db.wishlists.createIndex({ userId: 1 })
print(`Inserted ${wishlists.length} wishlists`)

// ---------------------
// Wishlist Items (1000)
// ---------------------
const wishlistItems = []
for (let i = 1; i <= 1000; i++) {
  wishlistItems.push({
    _id: i,
    wishlistId: (i % 300) + 1,
    productId: (i % 200) + 1,
    addedAt: pastDate(i * 2),
  })
}
db.wishlist_items.insertMany(wishlistItems)
db.wishlist_items.createIndex({ wishlistId: 1 })
db.wishlist_items.createIndex({ productId: 1 })
print(`Inserted ${wishlistItems.length} wishlist_items`)

// ---------------------
// Audit Log (5000) — 20 rows with orphaned userId
// ---------------------
const auditLogs = []
const actions = ['login', 'logout', 'create', 'update', 'delete', 'view', 'export']
const entities = ['user', 'product', 'order', 'review', 'payment', 'settings']
for (let i = 1; i <= 4980; i++) {
  auditLogs.push({
    _id: i,
    userId: (i % 500) + 1,
    action: actions[i % actions.length],
    entityType: entities[i % entities.length],
    entityId: i % 200,
    details: { ip: `192.168.1.${i % 255}`, userAgent: `Browser/${i % 10}` },
    createdAt: pastDate(i * 0.5),
  })
}
// 20 orphaned audit log entries
for (let i = 4981; i <= 5000; i++) {
  auditLogs.push({
    _id: i,
    userId: 99990 + (i - 4980),
    action: 'login',
    entityType: 'user',
    entityId: 0,
    details: { ip: '10.0.0.1', note: 'orphaned entry' },
    createdAt: pastDate(i),
  })
}
db.audit_log.insertMany(auditLogs)
// Intentionally NO index on userId
print(`Inserted ${auditLogs.length} audit_log entries (20 orphaned)`)

// ---------------------
// Settings (50)
// ---------------------
const settingsList = []
for (let i = 1; i <= 50; i++) {
  settingsList.push({
    _id: i,
    key: `setting_${i}`,
    value: `value_${i}`,
    updatedAt: pastDate(i * 24),
  })
}
db.settings.insertMany(settingsList)
// Intentionally no additional indexes
print(`Inserted ${settingsList.length} settings`)

// ---------------------
// Notifications (3000)
// ---------------------
const notifications = []
const notifTypes = ['order_update', 'promotion', 'system', 'review_reply', 'shipping']
for (let i = 1; i <= 3000; i++) {
  notifications.push({
    _id: i,
    userId: (i % 500) + 1,
    type: notifTypes[i % notifTypes.length],
    message: `Notification message ${i}`,
    read: i % 3 === 0,
    createdAt: pastDate(i * 0.3),
  })
}
db.notifications.insertMany(notifications)
// Intentionally NO index on userId
print(`Inserted ${notifications.length} notifications`)

// ---------------------
// Sessions (1000)
// ---------------------
const sessions = []
for (let i = 1; i <= 1000; i++) {
  sessions.push({
    _id: i,
    userId: (i % 500) + 1,
    token: `tok_${String(i).padStart(8, '0')}_${Math.random().toString(36).substring(2, 10)}`,
    ipAddress: `192.168.${i % 255}.${(i * 7) % 255}`,
    expiresAt: new Date(Date.now() + i * 3600000),
    createdAt: pastDate(i * 2),
  })
}
db.sessions.insertMany(sessions)
db.sessions.createIndex({ userId: 1 })
db.sessions.createIndex({ token: 1 }, { unique: true })
print(`Inserted ${sessions.length} sessions`)

print('')
print('=== MongoDB seed complete ===')
print('Total collections: 20')
print('Intentional issues:')
print('  - 5 orders with userId=99999 (orphaned reference)')
print('  - 3 order_items with productId=99999 (orphaned reference)')
print('  - 20 audit_log entries with nonexistent userIds')
print('  - No index on audit_log.userId')
print('  - No index on notifications.userId')
