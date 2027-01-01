// Staff logins and what each role may do. The server enforces this; hiding screens is not enough.
import bcrypt from 'bcryptjs';
import { Buffer } from 'node:buffer';
import { ApiError, audit, fail, text, uuid } from './restaurant-operations.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ['Manager', 'Cashier', 'Franchisee'];

const CASHIER_ALLOWED = [
  ['GET', /^(branches|settings)$/],
  ['GET', /^branches\/[^/]+\/(products|orders)$/],
  ['POST', /^branches\/[^/]+\/orders$/],
  ['PATCH', /^branches\/[^/]+\/orders\/[^/]+\/status$/],
  ['PATCH', /^branches\/[^/]+\/bills\/[^/]+\/pay$/],
  ['POST', /^brain\/promise\/estimate$/],
];

// A franchisee runs one branch: billing, kitchen, stock and its QR code. Menu and prices stay with the owner.
const FRANCHISEE_ALLOWED = [
  ...CASHIER_ALLOWED,
  ['PUT', /^branches\/[^/]+\/products\/[^/]+\/(inventory|availability)$/],
  ['GET', /^branches\/[^/]+\/qr$/],
];

// Decisions that stay with the owner.
const OWNER_ONLY = [
  [/^(GET|POST|PUT|PATCH|DELETE)$/, /^staff(\/|$)/],
  [/^(POST|PUT)$/, /^branches(\/[^/]+)?$/],
  [/^PUT$/, /^(settings|brain\/settings)$/],
  [/^(POST|PATCH)$/, /^brain\/automations(?!\/run$)/],
];

export function assertAllowed(role, method, path, body, branchId) {
  if (!role) return;
  const denied = () => fail(403, `Your ${role} login cannot do this. Ask the owner.`);
  if (role === 'Cashier' || role === 'Franchisee') {
    const allowed = role === 'Cashier' ? CASHIER_ALLOWED : FRANCHISEE_ALLOWED;
    if (!allowed.some(([verb, route]) => verb === method && route.test(path))) denied();
    if (role === 'Franchisee') {
      // Never another branch, whether it is named in the address or in the request.
      const asked = /^branches\/([^/]+)\//.exec(path)?.[1] ?? (path === 'brain/promise/estimate' ? body?.branchId : branchId);
      if (!branchId || asked !== branchId) fail(403, 'Your login works only for your own branch.');
    }
    if (Number(body?.discountAmount) > 0) fail(403, 'Only the owner or a manager can give a discount.');
    return;
  }
  if (role !== 'Manager') denied();
  if (OWNER_ONLY.some(([verbs, route]) => verbs.test(method) && route.test(path))) denied();
  if (/^brain\/rescue\/transfers\/[^/]+$/.test(path) && ['Approved', 'Rejected'].includes(body?.status)) denied();
}

export async function handleStaff({ method, path, body, ownerId, pool, transaction }) {
  const match = /^staff(?:\/([^/]+))?$/.exec(path);
  if (!match) return null;
  const id = match[1];
  const list = async () => (await pool.query(
    `SELECT "Id" AS id, "FullName" AS "fullName", "Email" AS email, "Role" AS role, "IsActive" AS "isActive",
       "BranchId" AS "branchId"
     FROM "RestaurantStaff" WHERE "OwnerId" = $1 ORDER BY "FullName"`,
    [ownerId],
  )).rows;

  try {
    if (!id && method === 'GET') return { status: 200, data: await list() };
    const password = typeof body?.password === 'string' ? body.password : '';
    const passwordOk = password.length >= 12 && Buffer.byteLength(password, 'utf8') <= 72;

    if (!id && method === 'POST') {
      const name = text(body?.fullName);
      const email = text(body?.email).toLowerCase();
      if (!name || name.length > 120 || !emailPattern.test(email) || email.length > 256 ||
          !ROLES.includes(body?.role) || !passwordOk) {
        fail(400, 'Enter a name, email, role and a password of at least 12 characters.');
      }
      const branchId = body.role === 'Franchisee' ? body.branchId : null;
      if (body.role === 'Franchisee' && !uuid.test(branchId || '')) fail(400, 'Choose the branch for this franchisee.');
      const hash = await bcrypt.hash(password, 12);
      await transaction(async db => {
        if (branchId) {
          const own = await db.query(`SELECT 1 FROM "Branches" WHERE "Id" = $1 AND "OwnerId" = $2`, [branchId, ownerId]);
          if (!own.rowCount) fail(404, 'Branch was not found.');
        }
        const taken = await db.query(
          `SELECT 1 FROM "RestaurantUsers" WHERE "Email" = $1 UNION ALL SELECT 1 FROM "RestaurantStaff" WHERE "Email" = $1`,
          [email],
        );
        if (taken.rowCount) fail(409, 'This email is already in use.');
        await db.query(
          `INSERT INTO "RestaurantStaff" ("Id", "OwnerId", "FullName", "Email", "PasswordHash", "Role", "BranchId")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6)`,
          [ownerId, name, email, hash, body.role, branchId],
        );
        await audit(db, ownerId, null, 'staff.created', `${email}; role=${body.role}`);
      });
    } else if (id && method === 'PATCH') {
      if (!uuid.test(id)) fail(404, 'Staff member was not found.');
      if ((body?.role !== undefined && !ROLES.includes(body.role)) || (password && !passwordOk)) {
        fail(400, 'Check the role and password.');
      }
      const hash = password ? await bcrypt.hash(password, 12) : null;
      await transaction(async db => {
        if (body?.role === 'Franchisee') {
          const linked = await db.query(
            `SELECT 1 FROM "RestaurantStaff" WHERE "Id" = $1 AND "OwnerId" = $2 AND "BranchId" IS NOT NULL`, [id, ownerId]);
          if (!linked.rowCount) fail(400, 'Create a new franchisee login for a branch instead.');
        }
        const res = await db.query(
          `UPDATE "RestaurantStaff" SET "Role" = COALESCE($1, "Role"), "IsActive" = COALESCE($2, "IsActive"),
             "PasswordHash" = COALESCE($3, "PasswordHash")
           WHERE "Id" = $4 AND "OwnerId" = $5 RETURNING "Email" AS email, "Role" AS role, "IsActive" AS active`,
          [body.role ?? null, typeof body.isActive === 'boolean' ? body.isActive : null, hash, id, ownerId],
        );
        if (!res.rowCount) fail(404, 'Staff member was not found.');
        const row = res.rows[0];
        await audit(db, ownerId, null, 'staff.updated', `${row.email}; role=${row.role}; active=${row.active}`);
      });
    } else {
      fail(404, 'API endpoint was not found.');
    }
    return { status: 200, data: await list() };
  } catch (cause) {
    if (cause instanceof ApiError) return { status: cause.status, data: { message: cause.message } };
    throw cause;
  }
}
