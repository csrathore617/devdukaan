// Staff logins and what each role may do. The server enforces this; hiding screens is not enough.
import bcrypt from 'bcryptjs';
import { Buffer } from 'node:buffer';
import { ApiError, audit, fail, text, uuid } from './restaurant-operations.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLES = ['Manager', 'Cashier'];

const CASHIER_ALLOWED = [
  ['GET', /^(branches|settings)$/],
  ['GET', /^branches\/[^/]+\/(products|orders)$/],
  ['POST', /^branches\/[^/]+\/orders$/],
  ['PATCH', /^branches\/[^/]+\/orders\/[^/]+\/status$/],
  ['POST', /^brain\/promise\/estimate$/],
];

// Decisions that stay with the owner.
const OWNER_ONLY = [
  [/^(GET|POST|PUT|PATCH|DELETE)$/, /^staff(\/|$)/],
  [/^(POST|PUT)$/, /^branches(\/[^/]+)?$/],
  [/^PUT$/, /^(settings|brain\/settings)$/],
  [/^(POST|PATCH)$/, /^brain\/automations(?!\/run$)/],
];

export function assertAllowed(role, method, path, body) {
  if (!role) return;
  const denied = () => fail(403, `Your ${role} login cannot do this. Ask the owner.`);
  if (role === 'Cashier') {
    if (!CASHIER_ALLOWED.some(([verb, route]) => verb === method && route.test(path))) denied();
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
    `SELECT "Id" AS id, "FullName" AS "fullName", "Email" AS email, "Role" AS role, "IsActive" AS "isActive"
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
      const hash = await bcrypt.hash(password, 12);
      await transaction(async db => {
        const taken = await db.query(
          `SELECT 1 FROM "RestaurantUsers" WHERE "Email" = $1 UNION ALL SELECT 1 FROM "RestaurantStaff" WHERE "Email" = $1`,
          [email],
        );
        if (taken.rowCount) fail(409, 'This email is already in use.');
        await db.query(
          `INSERT INTO "RestaurantStaff" ("Id", "OwnerId", "FullName", "Email", "PasswordHash", "Role")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)`,
          [ownerId, name, email, hash, body.role],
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
