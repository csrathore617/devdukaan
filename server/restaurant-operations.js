// Products, branch inventory and orders. Mirrors RestaurantOperationsController.cs.
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER_TYPES = ['Dine In', 'Takeaway', 'Home Delivery', 'Online Order'];
const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Due'];
const NEXT_STATUS = {
  Pending: ['Preparing', 'Cancelled'],
  Preparing: ['Ready', 'Cancelled'],
  Ready: ['Served', 'Cancelled'],
};

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const fail = (status, message) => { throw new ApiError(status, message); };
export const text = value => (typeof value === 'string' ? value.trim() : '');
const wholeNumber = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

function productInput(body) {
  const name = text(body?.name);
  const category = text(body?.category) || 'Other';
  const price = body?.price;
  if (!name || name.length > 120 || category.length > 60 || typeof price !== 'number' ||
      !(price >= 0.01 && price <= 99999999) || typeof body?.vegetarian !== 'boolean') {
    fail(400, 'Enter a valid product name, category, price and food type.');
  }
  return { name, category, price: Math.round(price * 100) / 100, vegetarian: body.vegetarian };
}

export async function audit(db, ownerId, branchId, action, details) {
  await db.query(
    `INSERT INTO "AuditEntries" ("Id", "OwnerId", "BranchId", "Action", "Details", "CreatedAtUtc")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, NOW())`,
    [ownerId, branchId, action, details],
  );
}

async function listProducts(db, ownerId, branchId, productId = null) {
  const result = await db.query(
    `SELECT p."Id" AS id, p."Name" AS name, p."Category" AS category, p."Price"::float8 AS price,
       COALESCE(i."Quantity", 0) AS stock, p."IsVegetarian" AS veg,
       (p."IsActive" AND COALESCE(i."IsAvailable", FALSE)) AS available, i."BranchId" AS "branchId"
     FROM "RestaurantProducts" p
     LEFT JOIN "RestaurantInventoryItems" i
       ON i."ProductId" = p."Id" AND i."OwnerId" = p."OwnerId" AND i."BranchId" = $2
     WHERE p."OwnerId" = $1 AND ($3::uuid IS NULL OR p."Id" = $3::uuid)
     ORDER BY p."Name"`,
    [ownerId, branchId, productId],
  );
  return result.rows;
}

async function listOrders(db, ownerId, branchId, orderId = null) {
  const result = await db.query(
    `SELECT o."Id" AS id, o."OrderNumber" AS number, o."CreatedAtUtc" AS "createdAt",
       o."OrderType" AS "orderType", o."TableNumber" AS "table", o."PaymentMethod" AS "paymentMethod",
       o."Status" AS status, o."Subtotal"::float8 AS subtotal, o."TaxRate"::float8 AS "taxRate",
       o."TaxAmount"::float8 AS tax, o."Total"::float8 AS total,
       (SELECT json_agg(json_build_object('productId', i."ProductId", 'name', i."ProductName",
           'price', i."UnitPrice", 'quantity', i."Quantity", 'lineTotal', i."LineTotal") ORDER BY i."ProductName")
         FROM "RestaurantOrderItems" i WHERE i."OrderId" = o."Id") AS items
     FROM "RestaurantOrders" o
     WHERE o."OwnerId" = $1 AND o."BranchId" = $2 AND ($3::uuid IS NULL OR o."Id" = $3::uuid)
     ORDER BY o."CreatedAtUtc" DESC LIMIT 200`,
    [ownerId, branchId, orderId],
  );
  return result.rows.map(order => ({ ...order, date: order.createdAt.toISOString().slice(0, 10) }));
}

async function createProduct(db, ownerId, branchId, body) {
  const input = productInput(body);
  if (!wholeNumber(body.stock, 0, 1000000)) fail(400, 'Stock must be a whole number.');
  const id = (await db.query(
    `INSERT INTO "RestaurantProducts"
       ("Id", "OwnerId", "Name", "Category", "Price", "IsVegetarian", "IsActive", "CreatedAtUtc", "UpdatedAtUtc")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, TRUE, NOW(), NOW()) RETURNING "Id" AS id`,
    [ownerId, input.name, input.category, input.price, input.vegetarian],
  )).rows[0].id;
  await db.query(
    `INSERT INTO "RestaurantInventoryItems"
       ("Id", "OwnerId", "BranchId", "ProductId", "Quantity", "IsAvailable", "UpdatedAtUtc")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, TRUE, NOW())`,
    [ownerId, branchId, id, body.stock],
  );
  await audit(db, ownerId, branchId, 'product.created', input.name);
  return (await listProducts(db, ownerId, branchId, id))[0];
}

// action is '' (edit details), 'inventory' or 'availability'
async function updateProduct(db, ownerId, branchId, productId, action, body) {
  const product = (await listProducts(db, ownerId, branchId, productId))[0];
  if (!product) fail(404, 'Product was not found.');

  if (action === '') {
    const input = productInput(body);
    await db.query(
      `UPDATE "RestaurantProducts" SET "Name" = $1, "Category" = $2, "Price" = $3, "IsVegetarian" = $4,
         "UpdatedAtUtc" = NOW() WHERE "Id" = $5 AND "OwnerId" = $6`,
      [input.name, input.category, input.price, input.vegetarian, productId, ownerId],
    );
    await audit(db, ownerId, branchId, 'product.updated',
      `${product.name}; price=${product.price} -> ${input.name}; price=${input.price}`);
  } else {
    const isStock = action === 'inventory';
    if (isStock && !wholeNumber(body?.quantity, 0, 1000000)) fail(400, 'Stock must be a whole number.');
    if (!isStock && typeof body?.available !== 'boolean') fail(400, 'Availability must be true or false.');
    const column = isStock ? '"Quantity"' : '"IsAvailable"';
    await db.query(
      `INSERT INTO "RestaurantInventoryItems"
         ("Id", "OwnerId", "BranchId", "ProductId", "Quantity", "IsAvailable", "UpdatedAtUtc")
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, NOW())
       ON CONFLICT ("OwnerId", "BranchId", "ProductId")
       DO UPDATE SET ${column} = EXCLUDED.${column}, "UpdatedAtUtc" = NOW()`,
      [ownerId, branchId, productId, isStock ? body.quantity : 0, isStock ? false : body.available],
    );
    await audit(db, ownerId, branchId, isStock ? 'inventory.adjusted' : 'product.availability',
      isStock ? `${product.name}; ${product.stock} -> ${body.quantity}` : `${product.name}; available=${body.available}`);
  }
  return (await listProducts(db, ownerId, branchId, productId))[0];
}

async function createOrder(db, ownerId, branchId, body) {
  const items = Array.isArray(body?.items) ? body.items : [];
  if (!ORDER_TYPES.includes(body?.orderType)) fail(400, 'Order type is not supported.');
  if (!PAYMENT_METHODS.includes(body?.paymentMethod)) fail(400, 'Payment method is not supported.');
  if (!items.length || items.length > 50 ||
      items.some(item => !uuid.test(item?.productId) || !wholeNumber(item?.quantity, 1, 1000)) ||
      new Set(items.map(item => item.productId.toLowerCase())).size !== items.length) {
    fail(400, 'Order items are not valid.');
  }
  const table = body.orderType === 'Dine In' ? text(body.tableNumber) : '';
  if (table.length > 40) fail(400, 'Table number is too long.');

  const lines = [];
  // Sorted so that two orders for the same products cannot deadlock.
  for (const item of [...items].sort((a, b) => a.productId.localeCompare(b.productId))) {
    const updated = await db.query(
      `UPDATE "RestaurantInventoryItems" i SET "Quantity" = i."Quantity" - $4, "UpdatedAtUtc" = NOW()
       FROM "RestaurantProducts" p
       WHERE i."OwnerId" = $1 AND i."BranchId" = $2 AND i."ProductId" = $3 AND i."Quantity" >= $4
         AND i."IsAvailable" AND p."Id" = i."ProductId" AND p."OwnerId" = $1 AND p."IsActive"
       RETURNING p."Name" AS name, p."Price"::float8 AS price`,
      [ownerId, branchId, item.productId, item.quantity],
    );
    if (!updated.rowCount) fail(409, 'Stock changed or is unavailable. Refresh inventory and try again.');
    const { name, price } = updated.rows[0];
    lines.push({ ...item, name, price, paise: Math.round(price * 100) * item.quantity });
  }

  const setting = await db.query(`SELECT "TaxRate"::float8 AS rate FROM "RestaurantSettings" WHERE "OwnerId" = $1`, [ownerId]);
  const taxRate = setting.rows[0]?.rate ?? 5;
  const subtotal = lines.reduce((sum, line) => sum + line.paise, 0);
  const tax = Math.round(Math.round(subtotal * taxRate * 100) / 10000);
  const order = (await db.query(
    `INSERT INTO "RestaurantOrders" ("Id", "OwnerId", "BranchId", "OrderNumber", "OrderType", "TableNumber",
       "PaymentMethod", "Status", "Subtotal", "TaxRate", "TaxAmount", "Total", "CreatedAtUtc")
     SELECT g.id, $1, $2, 'DD-' || to_char(NOW() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || upper(left(replace(g.id::text, '-', ''), 8)),
       $3, $4, $5, 'Pending', $6, $7, $8, $9, NOW()
     FROM (SELECT gen_random_uuid() AS id) g
     RETURNING "Id" AS id, "OrderNumber" AS number`,
    [ownerId, branchId, body.orderType, table || null, body.paymentMethod,
      subtotal / 100, taxRate, tax / 100, (subtotal + tax) / 100],
  )).rows[0];
  for (const line of lines) {
    await db.query(
      `INSERT INTO "RestaurantOrderItems" ("Id", "OrderId", "ProductId", "ProductName", "UnitPrice", "Quantity", "LineTotal")
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)`,
      [order.id, line.productId, line.name, line.price, line.quantity, line.paise / 100],
    );
  }
  await audit(db, ownerId, branchId, 'order.created', `${order.number}; total=${(subtotal + tax) / 100}`);
  return (await listOrders(db, ownerId, branchId, order.id))[0];
}

async function updateOrderStatus(db, ownerId, branchId, orderId, status) {
  const order = (await db.query(
    `SELECT "OrderNumber" AS number, "Status" AS status FROM "RestaurantOrders"
     WHERE "Id" = $1 AND "OwnerId" = $2 AND "BranchId" = $3 FOR UPDATE`,
    [orderId, ownerId, branchId],
  )).rows[0];
  if (!order) fail(404, 'Order was not found.');
  if (!NEXT_STATUS[order.status]?.includes(status)) fail(409, `Order cannot move from ${order.status} to ${status}.`);
  await db.query(`UPDATE "RestaurantOrders" SET "Status" = $1 WHERE "Id" = $2`, [status, orderId]);
  if (status === 'Cancelled') {
    await db.query(
      `UPDATE "RestaurantInventoryItems" i SET "Quantity" = i."Quantity" + o."Quantity", "UpdatedAtUtc" = NOW()
       FROM "RestaurantOrderItems" o
       WHERE o."OrderId" = $1 AND i."ProductId" = o."ProductId" AND i."OwnerId" = $2 AND i."BranchId" = $3`,
      [orderId, ownerId, branchId],
    );
  }
  await audit(db, ownerId, branchId, 'order.status', `${order.number}; ${status}`);
  return (await listOrders(db, ownerId, branchId, orderId))[0];
}

// Returns null when the path is not a products or orders route.
export async function handleOperations({ method, path, body, ownerId, pool, transaction }) {
  const match = /^branches\/([^/]+)\/(products|orders)(?:\/([^/]+))?(?:\/(inventory|availability|status))?$/.exec(path);
  if (!match) return null;
  const [, branchId, resource, id, action = ''] = match;

  try {
    if (!uuid.test(branchId) || (id && !uuid.test(id))) fail(404, 'Not found.');
    const branch = await pool.query(
      `SELECT "IsActive" AS active FROM "Branches" WHERE "Id" = $1 AND "OwnerId" = $2`,
      [branchId, ownerId],
    );
    if (!branch.rowCount || (!branch.rows[0].active && action !== 'status')) fail(404, 'Branch was not found.');

    let data;
    if (resource === 'products' && !id && method === 'GET') {
      data = await listProducts(pool, ownerId, branchId);
    } else if (resource === 'products' && !id && method === 'POST') {
      data = await transaction(db => createProduct(db, ownerId, branchId, body));
    } else if (resource === 'products' && id && method === 'PUT' && action !== 'status') {
      data = await transaction(db => updateProduct(db, ownerId, branchId, id, action, body));
    } else if (resource === 'orders' && !id && method === 'GET') {
      data = await listOrders(pool, ownerId, branchId);
    } else if (resource === 'orders' && !id && method === 'POST') {
      data = await transaction(db => createOrder(db, ownerId, branchId, body));
    } else if (resource === 'orders' && id && method === 'PATCH' && action === 'status') {
      data = await transaction(db => updateOrderStatus(db, ownerId, branchId, id, body?.status));
    } else {
      fail(404, 'API endpoint was not found.');
    }
    return { status: 200, data };
  } catch (cause) {
    if (cause instanceof ApiError) return { status: cause.status, data: { message: cause.message } };
    throw cause;
  }
}
