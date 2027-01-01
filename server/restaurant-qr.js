// QR menu: a public menu link per branch, and orders placed by guests through it.
import { randomBytes } from 'node:crypto';
import { ApiError, audit, createOrder, fail, text, uuid } from './restaurant-operations.js';

const TOKEN = /^[A-Za-z0-9_-]{16,40}$/;
const newToken = () => randomBytes(18).toString('base64url');
const LINK_COLUMNS = '"Token" AS token, "IsEnabled" AS enabled, "DisplayName" AS "displayName"';

async function ownerLink(db, ownerId, branchId, changes) {
  const branch = await db.query(`SELECT "Name" AS name FROM "Branches" WHERE "Id" = $1 AND "OwnerId" = $2`, [branchId, ownerId]);
  if (!branch.rowCount) fail(404, 'Branch was not found.');
  await db.query(
    `INSERT INTO "RestaurantMenuLinks" ("BranchId", "OwnerId", "Token") VALUES ($1, $2, $3)
     ON CONFLICT ("BranchId") DO NOTHING`,
    [branchId, ownerId, newToken()],
  );
  if (changes) {
    const enabled = typeof changes.enabled === 'boolean' ? changes.enabled : null;
    const displayName = typeof changes.displayName === 'string' ? text(changes.displayName).slice(0, 120) : null;
    const token = changes.regenerate === true ? newToken() : null;
    await db.query(
      `UPDATE "RestaurantMenuLinks" SET "IsEnabled" = COALESCE($3::boolean, "IsEnabled"),
         "DisplayName" = COALESCE($4::varchar, "DisplayName"), "Token" = COALESCE($5::varchar, "Token")
       WHERE "BranchId" = $1 AND "OwnerId" = $2`,
      [branchId, ownerId, enabled, displayName, token],
    );
    if (enabled !== null || token) {
      await audit(db, ownerId, branchId, 'qr.menu', token ? 'new link created' : `enabled=${enabled}`);
    }
  }
  return (await db.query(`SELECT ${LINK_COLUMNS} FROM "RestaurantMenuLinks" WHERE "BranchId" = $1`, [branchId])).rows[0];
}

export async function handleQr({ method, path, body, ownerId, transaction }) {
  const match = /^branches\/([^/]+)\/qr$/.exec(path);
  if (!match || !['GET', 'PUT'].includes(method)) return null;
  try {
    if (!uuid.test(match[1])) fail(404, 'Branch was not found.');
    const data = await transaction(db => ownerLink(db, ownerId, match[1], method === 'PUT' ? body || {} : null));
    return { status: 200, data };
  } catch (cause) {
    if (cause instanceof ApiError) return { status: cause.status, data: { message: cause.message } };
    throw cause;
  }
}

// The link works only while it is switched on and the restaurant account is current.
async function findMenu(db, token) {
  const result = await db.query(
    `SELECT l."OwnerId" AS "ownerId", l."BranchId" AS "branchId", l."DisplayName" AS "displayName", b."Name" AS branch
     FROM "RestaurantMenuLinks" l
     JOIN "Branches" b ON b."Id" = l."BranchId" AND b."IsActive"
     JOIN "RestaurantUsers" u ON u."Id" = l."OwnerId" AND u."IsActive" AND u."ExpiresAtUtc" > NOW()
     WHERE l."Token" = $1 AND l."IsEnabled"`,
    [token],
  );
  if (!result.rowCount) fail(404, 'This menu is not available. Please ask the restaurant staff.');
  return result.rows[0];
}

async function publicMenu(db, token) {
  const menu = await findMenu(db, token);
  const items = await db.query(
    `SELECT p."Id" AS id, p."Name" AS name, p."Category" AS category, p."Price"::float8 AS price,
       p."IsVegetarian" AS veg, (i."Quantity" > 0) AS "inStock"
     FROM "RestaurantProducts" p
     JOIN "RestaurantInventoryItems" i ON i."ProductId" = p."Id" AND i."OwnerId" = p."OwnerId" AND i."BranchId" = $2
     WHERE p."OwnerId" = $1 AND p."IsActive" AND i."IsAvailable"
     ORDER BY p."Category", p."Name"`,
    [menu.ownerId, menu.branchId],
  );
  const setting = await db.query(`SELECT "TaxRate"::float8 AS rate FROM "RestaurantSettings" WHERE "OwnerId" = $1`, [menu.ownerId]);
  return {
    restaurant: menu.displayName || menu.branch,
    branch: menu.branch,
    taxRate: setting.rows[0]?.rate ?? 5,
    items: items.rows,
  };
}

async function placeGuestOrder(db, token, body) {
  const menu = await findMenu(db, token);
  const items = Array.isArray(body?.items) ? body.items : [];
  if (!items.length || items.length > 20 || items.some(item => !(item?.quantity >= 1 && item.quantity <= 20))) {
    fail(400, 'Choose between 1 and 20 of each item, and at most 20 different items.');
  }
  const table = text(body.table).slice(0, 40);
  const guestName = text(body.guestName).slice(0, 60);
  if (!table || !guestName) fail(400, 'Enter your table number and name.');
  // Guests cannot set prices, discounts or payment: only items, quantities, table and name.
  const order = await createOrder(db, menu.ownerId, menu.branchId, {
    orderType: 'Dine In',
    tableNumber: table,
    paymentMethod: 'Due',
    items: items.map(item => ({ productId: item.productId, quantity: item.quantity })),
  });
  await db.query(`UPDATE "RestaurantOrders" SET "Source" = 'QR', "GuestName" = $1 WHERE "Id" = $2`,
    [guestName, order.id]);
  // The whole unpaid bill of the table, without other guests' names.
  const bill = (await db.query(
    `SELECT i."ProductName" AS name, i."UnitPrice"::float8 AS price, SUM(i."Quantity")::int AS quantity
     FROM "RestaurantOrders" o JOIN "RestaurantOrderItems" i ON i."OrderId" = o."Id"
     WHERE o."OwnerId" = $1 AND o."BranchId" = $2 AND COALESCE(o."BillId", o."Id") = $3
       AND o."PaymentMethod" = 'Due' AND o."Status" <> 'Cancelled'
     GROUP BY i."ProductName", i."UnitPrice" ORDER BY i."ProductName"`,
    [menu.ownerId, menu.branchId, order.billId],
  )).rows;
  const totals = (await db.query(
    `SELECT SUM("TaxAmount")::float8 AS tax, SUM("Total")::float8 AS total, COUNT(*)::int AS orders
     FROM "RestaurantOrders"
     WHERE "OwnerId" = $1 AND "BranchId" = $2 AND COALESCE("BillId", "Id") = $3
       AND "PaymentMethod" = 'Due' AND "Status" <> 'Cancelled'`,
    [menu.ownerId, menu.branchId, order.billId],
  )).rows[0];
  return {
    number: order.number, total: order.total, table: order.table, minutes: order.promisedPrepMinutes,
    bill: { items: bill, ...totals },
  };
}

// Routes that need no sign-in. Returns null for every other path.
export async function handlePublicMenu({ method, path, body, pool, transaction, allow }) {
  const match = /^public\/menu\/([^/]+?)(\/orders)?$/.exec(path);
  if (!match) return null;
  const [, token, orders] = match;
  try {
    if (!TOKEN.test(token)) fail(404, 'This menu is not available. Please ask the restaurant staff.');
    if (method === 'GET' && !orders) {
      if (!(await allow('menu', 60))) fail(429, 'Too many requests. Please wait a moment.');
      return { status: 200, data: await publicMenu(pool, token) };
    }
    if (method === 'POST' && orders) {
      if (!(await allow('guest-order', 5))) fail(429, 'Too many orders from this network. Please wait a minute or ask the staff.');
      return { status: 201, data: await transaction(db => placeGuestOrder(db, token, body)) };
    }
    fail(404, 'API endpoint was not found.');
  } catch (cause) {
    if (cause instanceof ApiError) return { status: cause.status, data: { message: cause.message } };
    throw cause;
  }
  return null;
}
