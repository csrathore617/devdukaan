import { AsyncLocalStorage } from 'node:async_hooks';
// Products, branch inventory and orders. Mirrors RestaurantOperationsController.cs.
// Extended with optional discount, transaction charge, CustomerId, and Promise Engine ETA tracking.
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORDER_TYPES = ['Dine In', 'Takeaway', 'Home Delivery', 'Online Order'];
const PAYMENT_METHODS = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Due'];
const OPEN_BILL_HOURS = 6; // an unpaid table bill older than this is not added to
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

// Set for staff sessions, so that the history shows who acted.
export const actorContext = new AsyncLocalStorage();

export async function audit(db, ownerId, branchId, action, details) {
  const actor = actorContext.getStore();
  await db.query(
    `INSERT INTO "AuditEntries" ("Id", "OwnerId", "BranchId", "Action", "Details", "CreatedAtUtc")
     VALUES (gen_random_uuid(), $1, $2, $3, $4, NOW())`,
    [ownerId, branchId, action, actor ? `${details}; by ${actor}` : details],
  );
}

async function listProducts(db, ownerId, branchId, productId = null) {
  const result = await db.query(
    `SELECT p."Id" AS id, p."Name" AS name, p."Category" AS category, p."Price"::float8 AS price,
       COALESCE(i."Quantity", 0) AS stock, p."IsVegetarian" AS veg,
       (p."IsActive" AND COALESCE(i."IsAvailable", FALSE)) AS available, i."BranchId" AS "branchId",
       COALESCE(p."StandardPrepMinutes", 12) AS "prepMinutes",
       COALESCE(p."DishComplexity", 'Medium') AS complexity,
       COALESCE(p."KitchenStation", 'Main Kitchen') AS "kitchenStation",
       COALESCE(p."RecipeVersion", 1) AS "recipeVersion"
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
       COALESCE(o."DiscountAmount", 0)::float8 AS "discountAmount",
       o."DiscountReason" AS "discountReason",
       COALESCE(o."TransactionCharge", 0)::float8 AS "transactionCharge",
       COALESCE(o."RefundAmount", 0)::float8 AS "refundAmount",
       o."CustomerId" AS "customerId",
       o."PromisedPrepMinutes" AS "promisedPrepMinutes",
       o."ActualPrepMinutes" AS "actualPrepMinutes",
       o."DelayedAlertSent" AS "delayedAlertSent",
       o."Source" AS source, o."GuestName" AS "guestName", COALESCE(o."BillId", o."Id") AS "billId",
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

async function estimatePromisedMinutes(db, ownerId, branchId, lines, settings) {
  const queueRes = await db.query(
    `SELECT COUNT(*)::int AS active FROM "RestaurantOrders"
     WHERE "OwnerId" = $1 AND "BranchId" = $2 AND "Status" IN ('Pending', 'Preparing')`,
    [ownerId, branchId],
  );
  const activeOrders = queueRes.rows[0]?.active ?? 0;
  const capacity = Math.max(1, settings.stationCapacity || 4);
  const staff = Math.max(1, settings.activeStaff || 2);
  const complexityFactor = value => (value === 'High' ? 1.35 : value === 'Low' ? 0.85 : 1);
  const basePrep = lines.reduce(
    (max, line) => Math.max(max, Math.round((line.prepMinutes || 12) * complexityFactor(line.complexity))),
    8,
  );
  const queuePenalty = Math.ceil((activeOrders * 5) / Math.min(capacity, Math.max(1, staff)));
  const itemPenalty = Math.max(0, lines.reduce((sum, l) => sum + l.quantity, 0) - 2) * 1.5;
  return Math.max(5, Math.min(180, Math.round(basePrep + queuePenalty + itemPenalty)));
}

// Closes a table bill: every unpaid order on it gets the payment mode used.
async function payBill(db, ownerId, branchId, billId, paymentMethod) {
  if (!PAYMENT_METHODS.includes(paymentMethod) || paymentMethod === 'Due') fail(400, 'Choose Cash, UPI, Card or Bank transfer.');
  const paid = await db.query(
    `UPDATE "RestaurantOrders" o SET "PaymentMethod" = $4::varchar,
       "TransactionCharge" = CASE WHEN $4::varchar = 'Cash' THEN 0 ELSE ROUND(o."Total" * COALESCE(
         (SELECT "DefaultTransactionFeePercent" FROM "RestaurantSettings" WHERE "OwnerId" = $1), 2) / 100, 2) END
     WHERE o."OwnerId" = $1 AND o."BranchId" = $2 AND COALESCE(o."BillId", o."Id") = $3
       AND o."PaymentMethod" = 'Due' AND o."Status" <> 'Cancelled'
     RETURNING o."Total"::float8 AS total`,
    [ownerId, branchId, billId, paymentMethod],
  );
  if (!paid.rowCount) fail(409, 'This bill is already paid or was not found.');
  const total = paid.rows.reduce((sum, row) => sum + Math.round(row.total * 100), 0) / 100;
  await audit(db, ownerId, branchId, 'bill.paid', `orders=${paid.rowCount}; total=${total}; ${paymentMethod}`);
  return { total, orders: paid.rowCount };
}

export async function createOrder(db, ownerId, branchId, body) {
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

  const discountInput = Number(body?.discountAmount ?? 0);
  if (!Number.isFinite(discountInput) || discountInput < 0 || discountInput > 10000000) {
    fail(400, 'Discount must be a valid non-negative number.');
  }
  const discountReason = text(body?.discountReason).slice(0, 120) || null;

  let customerId = null;
  if (body?.customerId) {
    if (!uuid.test(body.customerId)) fail(400, 'Customer ID is not valid.');
    const custCheck = await db.query(
      `SELECT "Id" FROM "RestaurantCustomers" WHERE "Id" = $1 AND "OwnerId" = $2`,
      [body.customerId, ownerId],
    );
    if (!custCheck.rowCount) fail(404, 'Customer was not found.');
    customerId = body.customerId;
  }

  const lines = [];
  // Sorted so that two orders for the same products cannot deadlock.
  for (const item of [...items].sort((a, b) => a.productId.localeCompare(b.productId))) {
    const updated = await db.query(
      `UPDATE "RestaurantInventoryItems" i SET "Quantity" = i."Quantity" - $4, "UpdatedAtUtc" = NOW()
       FROM "RestaurantProducts" p
       WHERE i."OwnerId" = $1 AND i."BranchId" = $2 AND i."ProductId" = $3 AND i."Quantity" >= $4
         AND i."IsAvailable" AND p."Id" = i."ProductId" AND p."OwnerId" = $1 AND p."IsActive"
       RETURNING p."Name" AS name, p."Price"::float8 AS price,
         COALESCE(p."StandardPrepMinutes", 12) AS "prepMinutes",
         COALESCE(p."DishComplexity", 'Medium') AS complexity`,
      [ownerId, branchId, item.productId, item.quantity],
    );
    if (!updated.rowCount) fail(409, 'Stock changed or is unavailable. Refresh inventory and try again.');
    const { name, price, prepMinutes, complexity } = updated.rows[0];
    lines.push({ ...item, name, price, prepMinutes, complexity, paise: Math.round(price * 100) * item.quantity });
  }

  const settingRes = await db.query(
    `SELECT "TaxRate"::float8 AS rate,
       COALESCE("DefaultTransactionFeePercent", 2)::float8 AS "feePct",
       COALESCE("KitchenStationCapacity", 4)::int AS "stationCapacity",
       COALESCE("ActiveKitchenStaff", 2)::int AS "activeStaff",
       COALESCE("AiEnabled", FALSE) AS "aiEnabled"
     FROM "RestaurantSettings" WHERE "OwnerId" = $1`,
    [ownerId],
  );
  const setting = settingRes.rows[0] || { rate: 5, feePct: 2, stationCapacity: 4, activeStaff: 2, aiEnabled: false };
  const taxRate = setting.rate ?? 5;
  const subtotalPaise = lines.reduce((sum, line) => sum + line.paise, 0);
  const discountPaise = Math.min(subtotalPaise, Math.round(discountInput * 100));
  const taxablePaise = Math.max(0, subtotalPaise - discountPaise);
  const taxPaise = Math.round(Math.round(taxablePaise * taxRate * 100) / 10000);
  const totalPaise = taxablePaise + taxPaise;
  const feeApplies = ['Card', 'UPI', 'Bank transfer'].includes(body.paymentMethod);
  const txChargePaise = feeApplies ? Math.round((totalPaise * setting.feePct) / 100) : 0;
  const promisedPrep = await estimatePromisedMinutes(db, ownerId, branchId, lines, setting);

  // An unpaid dine-in order joins the bill already open for that table.
  let billId = null;
  if (table && body.paymentMethod === 'Due') {
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`bill:${branchId}:${table.toLowerCase()}`]);
    billId = (await db.query(
      `SELECT COALESCE("BillId", "Id") AS id FROM "RestaurantOrders"
       WHERE "OwnerId" = $1 AND "BranchId" = $2 AND LOWER("TableNumber") = LOWER($3) AND "OrderType" = 'Dine In'
         AND "PaymentMethod" = 'Due' AND "Status" <> 'Cancelled'
         AND "CreatedAtUtc" > NOW() - ($4 * INTERVAL '1 hour')
       ORDER BY "CreatedAtUtc" DESC LIMIT 1`,
      [ownerId, branchId, table, OPEN_BILL_HOURS],
    )).rows[0]?.id ?? null;
  }

  const order = (await db.query(
    `INSERT INTO "RestaurantOrders" ("Id", "OwnerId", "BranchId", "OrderNumber", "OrderType", "TableNumber",
       "PaymentMethod", "Status", "Subtotal", "TaxRate", "TaxAmount", "Total",
       "DiscountAmount", "DiscountReason", "TransactionCharge", "CustomerId", "PromisedPrepMinutes", "CreatedAtUtc", "BillId")
     SELECT g.id, $1, $2, 'DD-' || to_char(NOW() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || upper(left(replace(g.id::text, '-', ''), 8)),
       $3, $4, $5, 'Pending', $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW(), COALESCE($15::uuid, g.id)
     FROM (SELECT gen_random_uuid() AS id) g
     RETURNING "Id" AS id, "OrderNumber" AS number`,
    [ownerId, branchId, body.orderType, table || null, body.paymentMethod,
      subtotalPaise / 100, taxRate, taxPaise / 100, totalPaise / 100,
      discountPaise / 100, discountReason, txChargePaise / 100, customerId, promisedPrep, billId],
  )).rows[0];
  for (const line of lines) {
    await db.query(
      `INSERT INTO "RestaurantOrderItems" ("Id", "OrderId", "ProductId", "ProductName", "UnitPrice", "Quantity", "LineTotal")
       VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)`,
      [order.id, line.productId, line.name, line.price, line.quantity, line.paise / 100],
    );
  }
  // Take recipe quantities from tracked branch stock. A sale is never blocked by this,
  // and the amount actually taken is stored so that cancelling returns exactly that.
  const needed = await db.query(
    `SELECT r."IngredientId" AS "ingredientId", SUM(r."Quantity" * i."Quantity")::numeric(12, 4) AS quantity
     FROM "RestaurantOrderItems" i
     JOIN "RestaurantRecipeItems" r ON r."ProductId" = i."ProductId" AND r."OwnerId" = $2
     WHERE i."OrderId" = $1 GROUP BY r."IngredientId" ORDER BY r."IngredientId"`,
    [order.id, ownerId],
  );
  for (const need of needed.rows) {
    const stock = (await db.query(
      `SELECT "Id" AS id, LEAST("Quantity", $4::numeric) AS used FROM "RestaurantIngredientStock"
       WHERE "OwnerId" = $1 AND "BranchId" = $2 AND "IngredientId" = $3 FOR UPDATE`,
      [ownerId, branchId, need.ingredientId, need.quantity],
    )).rows[0];
    if (!stock) continue;
    await db.query(
      `UPDATE "RestaurantIngredientStock" SET "Quantity" = "Quantity" - $2::numeric, "LastMovedAtUtc" = NOW(),
         "UpdatedAtUtc" = NOW() WHERE "Id" = $1`,
      [stock.id, stock.used],
    );
    await db.query(
      `INSERT INTO "RestaurantOrderIngredientUsage" ("OrderId", "IngredientId", "Quantity") VALUES ($1, $2, $3)`,
      [order.id, need.ingredientId, stock.used],
    );
  }
  await audit(db, ownerId, branchId, 'order.created',
    `${order.number}; total=${totalPaise / 100}; discount=${discountPaise / 100}; eta=${promisedPrep}m`);

  if (setting.aiEnabled && body.orderType === 'Online Order') {
    const rules = await db.query(
      `SELECT "Id" AS id, "Name" AS name FROM "RestaurantAutomationRules"
       WHERE "OwnerId" = $1 AND "TriggerEvent" = 'online_order_accepted' AND "IsEnabled" = TRUE`,
      [ownerId],
    );
    for (const rule of rules.rows) {
      await db.query(
        `INSERT INTO "RestaurantAutomationLogs" ("Id", "OwnerId", "BranchId", "RuleId", "TriggerEvent", "Status", "Summary", "PayloadJson")
         VALUES (gen_random_uuid(), $1, $2, $3, 'online_order_accepted', 'Executed', $4, $5::jsonb)`,
        [ownerId, branchId, rule.id, `Routed ${order.number} (${lines.length} items) to kitchen stations`,
          JSON.stringify({ orderNumber: order.number, promisedPrepMinutes: promisedPrep })],
      );
    }
  }

  return (await listOrders(db, ownerId, branchId, order.id))[0];
}

async function updateOrderStatus(db, ownerId, branchId, orderId, status) {
  const order = (await db.query(
    `SELECT "OrderNumber" AS number, "Status" AS status, "CreatedAtUtc" AS "createdAt",
       "PreparingStartedAtUtc" AS "startedAt", "PromisedPrepMinutes" AS "promisedPrepMinutes",
       "CustomerId" AS "customerId"
     FROM "RestaurantOrders"
     WHERE "Id" = $1 AND "OwnerId" = $2 AND "BranchId" = $3 FOR UPDATE`,
    [orderId, ownerId, branchId],
  )).rows[0];
  if (!order) fail(404, 'Order was not found.');
  if (!NEXT_STATUS[order.status]?.includes(status)) fail(409, `Order cannot move from ${order.status} to ${status}.`);

  let actualPrep = null;
  let delayed;
  if (status === 'Preparing') {
    await db.query(
      `UPDATE "RestaurantOrders" SET "Status" = $1, "PreparingStartedAtUtc" = COALESCE("PreparingStartedAtUtc", NOW()) WHERE "Id" = $2`,
      [status, orderId],
    );
  } else if (status === 'Ready') {
    const startRef = new Date(order.startedAt || order.createdAt).getTime();
    actualPrep = Math.max(0, Math.round((Date.now() - startRef) / 60000));
    delayed = Boolean(order.promisedPrepMinutes && actualPrep > order.promisedPrepMinutes * 1.25);
    await db.query(
      `UPDATE "RestaurantOrders" SET "Status" = $1, "ReadyAtUtc" = NOW(), "ActualPrepMinutes" = $2,
         "DelayedAlertSent" = ("DelayedAlertSent" OR $3) WHERE "Id" = $4`,
      [status, actualPrep, delayed, orderId],
    );
    if (delayed) {
      await db.query(
        `INSERT INTO "RestaurantServiceRecoveries"
           ("Id", "OwnerId", "BranchId", "OrderId", "CustomerId", "IssueType", "Severity",
            "Description", "SuggestedAction", "ProposedCompensation", "RequiresApproval", "Status")
         VALUES (gen_random_uuid(), $1, $2, $3, $4, 'Delayed-order', 'Medium', $5,
           'Send polite delay apology and request customer feedback after service.', 0, FALSE, 'Open')`,
        [ownerId, branchId, orderId, order.customerId,
          `Order ${order.number} took ${actualPrep} min vs promised ${order.promisedPrepMinutes} min.`],
      );
    }
  } else if (status === 'Served') {
    await db.query(`UPDATE "RestaurantOrders" SET "Status" = $1, "ServedAtUtc" = NOW() WHERE "Id" = $2`, [status, orderId]);
  } else {
    await db.query(`UPDATE "RestaurantOrders" SET "Status" = $1 WHERE "Id" = $2`, [status, orderId]);
  }

  if (status === 'Cancelled') {
    await db.query(
      `UPDATE "RestaurantIngredientStock" s SET "Quantity" = s."Quantity" + u."Quantity", "UpdatedAtUtc" = NOW()
       FROM "RestaurantOrderIngredientUsage" u
       WHERE u."OrderId" = $1 AND s."IngredientId" = u."IngredientId" AND s."OwnerId" = $2 AND s."BranchId" = $3`,
      [orderId, ownerId, branchId],
    );
    await db.query(
      `UPDATE "RestaurantInventoryItems" i SET "Quantity" = i."Quantity" + o."Quantity", "UpdatedAtUtc" = NOW()
       FROM "RestaurantOrderItems" o
       WHERE o."OrderId" = $1 AND i."ProductId" = o."ProductId" AND i."OwnerId" = $2 AND i."BranchId" = $3`,
      [orderId, ownerId, branchId],
    );
  }
  await audit(db, ownerId, branchId, 'order.status',
    `${order.number}; ${status}${actualPrep !== null ? `; actualPrep=${actualPrep}m` : ''}`);
  return (await listOrders(db, ownerId, branchId, orderId))[0];
}

// Returns null when the path is not a products or orders route.
export async function handleOperations({ method, path, body, ownerId, pool, transaction }) {
  const match = /^branches\/([^/]+)\/(products|orders|bills)(?:\/([^/]+))?(?:\/(inventory|availability|status|pay))?$/.exec(path);
  if (!match) return null;
  const [, branchId, resource, id, action = ''] = match;

  try {
    if (!uuid.test(branchId) || (id && !uuid.test(id))) fail(404, 'Not found.');
    const branch = await pool.query(
      `SELECT "IsActive" AS active FROM "Branches" WHERE "Id" = $1 AND "OwnerId" = $2`,
      [branchId, ownerId],
    );
    if (!branch.rowCount || (!branch.rows[0].active && !['status', 'pay'].includes(action))) fail(404, 'Branch was not found.');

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
    } else if (resource === 'bills' && id && method === 'PATCH' && action === 'pay') {
      data = await transaction(db => payBill(db, ownerId, branchId, id, body?.paymentMethod));
    } else {
      fail(404, 'API endpoint was not found.');
    }
    return { status: 200, data };
  } catch (cause) {
    if (cause instanceof ApiError) return { status: cause.status, data: { message: cause.message } };
    throw cause;
  }
}
