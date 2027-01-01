import { Buffer } from 'node:buffer';
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import process from 'node:process';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { handleCosting } from './restaurant-costing.js';
import { actorContext, handleOperations } from './restaurant-operations.js';
import { assertAllowed, handleStaff } from './restaurant-staff.js';
import { answerWithModel } from './restaurant-llm.js';
import { handleBrain } from './restaurant-brain.js';
import { generateBriefing, handleBrainOps, runAutomations } from './restaurant-brain-ops.js';
import { handlePublicMenu, handleQr } from './restaurant-qr.js';

const { Pool } = pg;
const ROLE_CLAIM = 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role';
const NAME_CLAIM = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name';
const ID_CLAIM = 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier';
const DEFAULT_ISSUER = 'DevDukaan.Api';
const DEFAULT_AUDIENCE = 'DevDukaan.Web';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

let pool;

function getPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured.');
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 1,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
    });
  }
  return pool;
}

function send(res, status, data) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function error(res, status, message) {
  send(res, status, { message });
}

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function jwtKey() {
  const key = process.env.JWT_SETTINGS_KEY;
  if (!key || Buffer.byteLength(key, 'utf8') < 32) {
    throw new Error('JWT_SETTINGS_KEY must contain at least 32 UTF-8 bytes.');
  }
  return key;
}

// The installed app belongs to one person's phone, so it stays signed in longer than a browser.
const sessionSeconds = app => (app === true ? 30 * 24 : 8) * 60 * 60;
// Changes when a staff password is reset, which ends that person's sessions.
const passwordStamp = hash => createHash('sha256').update(hash).digest('base64url').slice(0, 16);

function signToken({ id, name, email, role, lifetimeSeconds, staffId, stamp }) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: process.env.JWT_SETTINGS_ISSUER || DEFAULT_ISSUER,
    aud: process.env.JWT_SETTINGS_AUDIENCE || DEFAULT_AUDIENCE,
    iat: now,
    exp: now + lifetimeSeconds,
    sub: String(id),
    email,
    [ID_CLAIM]: String(id),
    [NAME_CLAIM]: name,
    [ROLE_CLAIM]: role,
    ...(staffId ? { staffId, stamp } : {}),
  };
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify(claims));
  const body = `${header}.${payload}`;
  const signature = createHmac('sha256', jwtKey()).update(body).digest('base64url');
  return `${body}.${signature}`;
}

function verifyToken(req) {
  const match = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  if (!match) return null;

  const parts = match[1].split('.');
  if (parts.length !== 3) return null;
  const body = `${parts[0]}.${parts[1]}`;
  const expected = createHmac('sha256', jwtKey()).update(body).digest();
  let actual;
  let claims;
  try {
    actual = Buffer.from(parts[2], 'base64url');
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (header.alg !== 'HS256' || expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  } catch {
    return null;
  }

  const audience = process.env.JWT_SETTINGS_AUDIENCE || DEFAULT_AUDIENCE;
  if (
    claims.iss !== (process.env.JWT_SETTINGS_ISSUER || DEFAULT_ISSUER) ||
    !(claims.aud === audience || (Array.isArray(claims.aud) && claims.aud.includes(audience))) ||
    !Number.isFinite(claims.exp) ||
    claims.exp <= Math.floor(Date.now() / 1000)
  ) {
    return null;
  }

  return {
    id: claims[ID_CLAIM] || claims.sub,
    name: claims[NAME_CLAIM] || claims.name,
    role: claims[ROLE_CLAIM] || claims.role,
    staffId: claims.staffId,
    stamp: claims.stamp,
  };
}

function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) return req.body;
  if (typeof req.body === 'string') {
    try {
      const body = JSON.parse(req.body);
      return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
    } catch {
      return null;
    }
  }
  return null;
}

function isValidGuid(value) {
  return typeof value === 'string' && uuidPattern.test(value);
}

function userResponse(user) {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    isActive: user.isActive,
    createdAtUtc: user.createdAtUtc,
    expiresAtUtc: user.expiresAtUtc,
    isExpired: new Date(user.expiresAtUtc).getTime() <= Date.now(),
  };
}

function getClientIp(req) {
  return req.headers['x-nf-client-connection-ip'] ||
    (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.headers['x-real-ip'] ||
    'unknown';
}

async function checkRateLimit(req, scope, limit) {
  const now = new Date();
  const clientKey = createHmac('sha256', jwtKey()).update(getClientIp(req)).digest('hex');
  const result = await getPool().query(
    `INSERT INTO "ApiRateLimits" ("Key", "WindowStartedAtUtc", "Count")
     VALUES ($1, $2, 1)
     ON CONFLICT ("Key") DO UPDATE SET
       "WindowStartedAtUtc" = CASE
         WHEN "ApiRateLimits"."WindowStartedAtUtc" <= $2::timestamptz - interval '1 minute' THEN $2
         ELSE "ApiRateLimits"."WindowStartedAtUtc"
       END,
       "Count" = CASE
         WHEN "ApiRateLimits"."WindowStartedAtUtc" <= $2::timestamptz - interval '1 minute' THEN 1
         ELSE "ApiRateLimits"."Count" + 1
       END
     RETURNING "Count"`,
    [`${scope}:${clientKey}`, now],
  );
  return result.rows[0].Count <= limit;
}

const checkAuthRateLimit = req => checkRateLimit(req, 'auth', 10);

async function transaction(callback) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function createRestaurantSession(user, app) {
  const lifetimeSeconds = sessionSeconds(app);
  const expiresAt = new Date(Date.now() + lifetimeSeconds * 1000);
  const token = signToken({
    id: user.id,
    name: user.fullName,
    email: user.email,
    role: 'RestaurantUser',
    lifetimeSeconds,
  });
  return {
    token,
    tokenExpiresAtUtc: expiresAt.toISOString(),
    user: userResponse(user),
  };
}

// A staff session works on the owner's data with the staff member's permissions.
async function createStaffSession(staff, owner, app) {
  const lifetimeSeconds = sessionSeconds(app);
  return {
    token: signToken({
      id: owner.id, name: staff.fullName, email: staff.email, role: 'RestaurantUser',
      staffId: staff.id, stamp: passwordStamp(staff.passwordHash), lifetimeSeconds,
    }),
    tokenExpiresAtUtc: new Date(Date.now() + lifetimeSeconds * 1000).toISOString(),
    user: staffResponse(staff, owner),
  };
}

function staffResponse(staff, owner) {
  return { ...userResponse(owner), fullName: staff.fullName, email: staff.email, staffRole: staff.role, branchId: staff.branchId };
}

async function findStaff(where, value) {
  const result = await getPool().query(
    `SELECT s."Id" AS id, s."FullName" AS "fullName", s."Email" AS email, s."PasswordHash" AS "passwordHash",
       s."Role" AS role, s."BranchId" AS "branchId", u."Id" AS "ownerId", u."IsActive" AS "isActive",
       u."CreatedAtUtc" AS "createdAtUtc", u."ExpiresAtUtc" AS "expiresAtUtc"
     FROM "RestaurantStaff" s JOIN "RestaurantUsers" u ON u."Id" = s."OwnerId"
     WHERE ${where === 'id' ? 's."Id"' : 's."Email"'} = $1 AND s."IsActive" = TRUE
       AND u."IsActive" = TRUE AND u."ExpiresAtUtc" > NOW()`,
    [value],
  );
  return result.rows[0];
}

async function register(req, res) {
  const body = readBody(req);
  const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body?.password === 'string' ? body.password : '';
  if (!fullName || fullName.length > 120 || !emailPattern.test(email) || email.length > 256 ||
      password.length < 12 || password.length > 128 || Buffer.byteLength(password, 'utf8') > 72) {
    return error(res, 400, 'Please enter a valid name, email, and password (12-128 characters; max 72 UTF-8 bytes).');
  }

  const trialDays = Number.parseInt(process.env.RESTAURANT_TRIAL_DAYS || '14', 10);
  if (!Number.isInteger(trialDays) || trialDays < 1 || trialDays > 365) {
    throw new Error('RESTAURANT_TRIAL_DAYS must be between 1 and 365.');
  }

  const staffEmail = await getPool().query(`SELECT 1 FROM "RestaurantStaff" WHERE "Email" = $1`, [email]);
  if (staffEmail.rowCount) return error(res, 409, 'An account with this email already exists.');

  const passwordHash = await bcrypt.hash(password, 12);
  const expiresAt = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000);
  let result;
  try {
    result = await getPool().query(
      `INSERT INTO "RestaurantUsers" ("Id", "Email", "FullName", "PasswordHash", "IsActive", "CreatedAtUtc", "ExpiresAtUtc")
       VALUES (gen_random_uuid(), $1, $2, $3, TRUE, NOW(), $4)
       RETURNING "Id" AS id, "Email" AS email, "FullName" AS "fullName", "IsActive" AS "isActive",
         "CreatedAtUtc" AS "createdAtUtc", "ExpiresAtUtc" AS "expiresAtUtc"`,
      [email, fullName, passwordHash, expiresAt],
    );
  } catch (cause) {
    if (cause.code === '23505') return error(res, 409, 'An account with this email already exists.');
    throw cause;
  }
  return send(res, 200, await createRestaurantSession(result.rows[0], body.app));
}

async function login(req, res, administrator) {
  const body = readBody(req);
  const password = typeof body?.password === 'string' ? body.password : '';
  const loginField = administrator
    ? (typeof body?.userName === 'string' ? body.userName.trim() : '')
    : (typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '');
  if (!loginField || !password || password.length > 128) {
    return error(res, 400, 'Please provide valid login details.');
  }

  const query = administrator
    ? `SELECT "Id" AS id, "UserName" AS "userName", "Email" AS email, "PasswordHash" AS "passwordHash"
       FROM "AdminUsers" WHERE "UserName" = $1 AND "IsActive" = TRUE`
    : `SELECT "Id" AS id, "Email" AS email, "FullName" AS "fullName", "PasswordHash" AS "passwordHash",
         "IsActive" AS "isActive", "CreatedAtUtc" AS "createdAtUtc", "ExpiresAtUtc" AS "expiresAtUtc"
       FROM "RestaurantUsers" WHERE "Email" = $1`;
  const result = await getPool().query(query, [loginField]);
  const user = result.rows[0];
  if (!user && !administrator) {
    const staff = await findStaff('email', loginField);
    if (staff && await bcrypt.compare(password, staff.passwordHash)) {
      return send(res, 200, await createStaffSession(staff, { ...staff, id: staff.ownerId }, body.app));
    }
  }
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return error(res, 401, 'Invalid username or password.');
  }

  if (administrator) {
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
    return send(res, 200, {
      token: signToken({
        id: user.id,
        name: user.userName,
        email: user.email,
        role: 'Administrator',
        lifetimeSeconds: 60 * 60,
      }),
      expiresAtUtc: expiresAt.toISOString(),
    });
  }

  const state = await getPool().query(
    `SELECT "IsActive" AS "isActive", "ExpiresAtUtc" AS "expiresAtUtc"
     FROM "RestaurantUsers" WHERE "Id" = $1`,
    [user.id],
  );
  if (!state.rows[0].isActive) {
    return error(res, 403, 'This account is disabled. Contact the administrator.');
  }
  if (new Date(state.rows[0].expiresAtUtc).getTime() <= Date.now()) {
    return send(res, 403, {
      message: 'Your access has expired. Contact the administrator to renew your account.',
      expiresAtUtc: state.rows[0].expiresAtUtc,
    });
  }

  user.isActive = state.rows[0].isActive;
  user.expiresAtUtc = state.rows[0].expiresAtUtc;
  return send(res, 200, await createRestaurantSession(user, body.app));
}

async function requireUser(req, res, administrator) {
  const claims = verifyToken(req);
  const expectedRole = administrator ? 'Administrator' : 'RestaurantUser';
  if (!claims || claims.role !== expectedRole) {
    error(res, 401, 'Authentication is required.');
    return null;
  }
  if (!administrator) {
    const result = await getPool().query(
      `SELECT 1 FROM "RestaurantUsers"
       WHERE "Id" = $1 AND "IsActive" = TRUE AND "ExpiresAtUtc" > NOW()`,
      [claims.id],
    );
    if (!result.rowCount) {
      error(res, 401, 'Your restaurant account is inactive or expired.');
      return null;
    }
    if (claims.staffId) {
      const staff = await findStaff('id', claims.staffId);
      if (!staff || staff.ownerId !== claims.id || (claims.stamp && claims.stamp !== passwordStamp(staff.passwordHash))) {
        error(res, 401, 'Your staff login is disabled.');
        return null;
      }
      claims.staff = staff;
    }
  }
  return claims;
}

async function handleRestaurant(req, res, path) {
  const method = req.method;

  if (path === 'auth/register' && method === 'POST') {
    if (!(await checkAuthRateLimit(req))) return error(res, 429, 'Too many login attempts. Please wait a moment.');
    return register(req, res);
  }
  if (path === 'auth/login' && method === 'POST') {
    if (!(await checkAuthRateLimit(req))) return error(res, 429, 'Too many login attempts. Please wait a moment.');
    return login(req, res, false);
  }
  if (path === 'auth/me' && method === 'GET') {
    const claims = await requireUser(req, res, false);
    if (!claims) return;
    const result = await getPool().query(
      `SELECT "Id" AS id, "FullName" AS "fullName", "Email" AS email, "IsActive" AS "isActive",
         "CreatedAtUtc" AS "createdAtUtc", "ExpiresAtUtc" AS "expiresAtUtc"
       FROM "RestaurantUsers" WHERE "Id" = $1`,
      [claims.id],
    );
    const owner = result.rows[0];
    return send(res, 200, claims.staff ? staffResponse(claims.staff, owner) : userResponse(owner));
  }

  const guest = await handlePublicMenu({
    method, path, body: readBody(req), pool: getPool(), transaction,
    allow: (scope, limit) => checkRateLimit(req, scope, limit),
  });
  if (guest) return send(res, guest.status, guest.data);

  const claims = await requireUser(req, res, false);
  if (!claims) return;

  const context = { method, path, body: readBody(req), ownerId: claims.id, pool: getPool(), transaction };
  const role = claims.staff?.role;
  try {
    assertAllowed(role, method, path, context.body, claims.staff?.branchId);
  } catch (cause) {
    return error(res, cause.status || 403, cause.message);
  }
  if (role) actorContext.enterWith(`${claims.staff.email} (${role})`);
  else actorContext.enterWith(undefined);

  // The language model call runs outside any database transaction.
  if (path === 'brain/ask' && method === 'POST') {
    const answer = await handleBrain(context);
    if (answer.status !== 200) return send(res, answer.status, answer.data);
    return send(res, 200, await answerWithModel(getPool(), claims.id, answer.data));
  }
  const operation = await handleStaff(context)
    || await handleOperations(context)
    || await handleCosting(context)
    || await handleBrain(context)
    || await handleBrainOps(context)
    || await handleQr(context);
  if (operation) return send(res, operation.status, operation.data);

  if (path === 'branches' && method === 'GET') {
    const result = await getPool().query(
      `SELECT "Id" AS id, "OwnerId" AS "ownerId", "Name" AS name, "Address" AS address,
         "IsActive" AS "isActive", "CreatedAtUtc" AS "createdAtUtc"
       FROM "Branches" WHERE "OwnerId" = $1 AND ($2::uuid IS NULL OR "Id" = $2::uuid) ORDER BY "Name"`,
      [claims.id, role === 'Franchisee' ? claims.staff.branchId : null],
    );
    return send(res, 200, result.rows);
  }
  if (path === 'branches' && method === 'POST') {
    const body = readBody(req);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const address = typeof body?.address === 'string' ? body.address.trim() : '';
    if (!name || name.length > 120 || address.length > 300 || typeof body?.isActive !== 'boolean') {
      return error(res, 400, 'Enter a branch name, address, and active status.');
    }
    return transaction(async client => {
      try {
        const result = await client.query(
          `INSERT INTO "Branches" ("Id", "OwnerId", "Name", "Address", "IsActive", "CreatedAtUtc")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, NOW())
           RETURNING "Id" AS id, "OwnerId" AS "ownerId", "Name" AS name, "Address" AS address,
             "IsActive" AS "isActive", "CreatedAtUtc" AS "createdAtUtc"`,
          [claims.id, name, address, body.isActive],
        );
        const branch = result.rows[0];
        await client.query(
          `INSERT INTO "AuditEntries" ("Id", "OwnerId", "BranchId", "Action", "Details", "CreatedAtUtc")
           VALUES (gen_random_uuid(), $1, $2, 'branch.created', $3, NOW())`,
          [claims.id, branch.id, name],
        );
        return send(res, 200, branch);
      } catch (cause) {
        if (cause.code === '23505') return error(res, 409, 'A branch with this name already exists.');
        throw cause;
      }
    });
  }
  const branchMatch = /^branches\/([^/]+)$/.exec(path);
  if (branchMatch && method === 'PUT') {
    const id = branchMatch[1];
    if (!isValidGuid(id)) return error(res, 404, 'Branch was not found.');
    const body = readBody(req);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const address = typeof body?.address === 'string' ? body.address.trim() : '';
    if (!name || name.length > 120 || address.length > 300 || typeof body?.isActive !== 'boolean') {
      return error(res, 400, 'Enter a branch name, address, and active status.');
    }
    return transaction(async client => {
      const current = await client.query(
        `SELECT "Name" AS name, "IsActive" AS "isActive"
         FROM "Branches" WHERE "Id" = $1 AND "OwnerId" = $2 FOR UPDATE`,
        [id, claims.id],
      );
      if (!current.rowCount) return error(res, 404, 'Branch was not found.');
      try {
        const result = await client.query(
          `UPDATE "Branches" SET "Name" = $1, "Address" = $2, "IsActive" = $3
           WHERE "Id" = $4 AND "OwnerId" = $5
           RETURNING "Id" AS id, "OwnerId" AS "ownerId", "Name" AS name, "Address" AS address,
             "IsActive" AS "isActive", "CreatedAtUtc" AS "createdAtUtc"`,
          [name, address, body.isActive, id, claims.id],
        );
        await client.query(
          `INSERT INTO "AuditEntries" ("Id", "OwnerId", "BranchId", "Action", "Details", "CreatedAtUtc")
           VALUES (gen_random_uuid(), $1, $2, 'branch.updated', $3, NOW())`,
          [claims.id, id, `${current.rows[0].name} (active=${current.rows[0].isActive}) -> ${name} (active=${body.isActive})`],
        );
        return send(res, 200, result.rows[0]);
      } catch (cause) {
        if (cause.code === '23505') return error(res, 409, 'A branch with this name already exists.');
        throw cause;
      }
    });
  }
  if (path === 'settings' && method === 'GET') {
    const result = await getPool().query(
      `SELECT "AiEnabled" AS "aiEnabled", "TaxRate"::float8 AS "taxRate" FROM "RestaurantSettings" WHERE "OwnerId" = $1`,
      [claims.id],
    );
    return send(res, 200, { aiEnabled: result.rows[0]?.aiEnabled ?? false, taxRate: result.rows[0]?.taxRate ?? 5 });
  }
  if (path === 'settings' && method === 'PUT') {
    const body = readBody(req);
    const taxRate = body?.taxRate ?? null;
    if (typeof body?.aiEnabled !== 'boolean') return error(res, 400, 'AI enabled status must be a boolean.');
    if (taxRate !== null && !(typeof taxRate === 'number' && taxRate >= 0 && taxRate <= 100)) {
      return error(res, 400, 'Tax rate must be between 0 and 100 percent.');
    }
    return transaction(async client => {
      const saved = await client.query(
        `INSERT INTO "RestaurantSettings" ("OwnerId", "AiEnabled", "TaxRate", "UpdatedAtUtc")
         VALUES ($1, $2, COALESCE($3, 5), NOW())
         ON CONFLICT ("OwnerId") DO UPDATE SET "AiEnabled" = EXCLUDED."AiEnabled",
           "TaxRate" = COALESCE($3, "RestaurantSettings"."TaxRate"), "UpdatedAtUtc" = NOW()
         RETURNING "AiEnabled" AS "aiEnabled", "TaxRate"::float8 AS "taxRate"`,
        [claims.id, body.aiEnabled, taxRate],
      );
      await client.query(
        `INSERT INTO "AuditEntries" ("Id", "OwnerId", "Action", "Details", "CreatedAtUtc")
         VALUES (gen_random_uuid(), $1, 'settings.ai', $2, NOW())`,
        [claims.id, `aiEnabled=${body.aiEnabled}; taxRate=${saved.rows[0].taxRate}`],
      );
      return send(res, 200, saved.rows[0]);
    });
  }
  if (path === 'audit' && method === 'GET') {
    const result = await getPool().query(
      `SELECT "Id" AS id, "OwnerId" AS "ownerId", "BranchId" AS "branchId", "Action" AS action,
         "Details" AS details, "CreatedAtUtc" AS "createdAtUtc"
       FROM "AuditEntries" WHERE "OwnerId" = $1 ORDER BY "CreatedAtUtc" DESC LIMIT 200`,
      [claims.id],
    );
    return send(res, 200, result.rows);
  }

  return error(res, 404, 'API endpoint was not found.');
}

async function handleAdmin(req, res, path) {
  if (path === 'health' && req.method === 'GET') {
    const result = await getPool().query(
      `SELECT to_regclass('public."RestaurantUsers"') IS NOT NULL AS "usersTableExists",
         to_regclass('public."Branches"') IS NOT NULL AS "branchesTableExists"`,
    );
    if (!result.rows[0].usersTableExists || !result.rows[0].branchesTableExists) {
      return error(res, 503, 'Restaurant API database schema is missing. Apply the Supabase migration.');
    }
    return send(res, 200, { status: 'ok' });
  }
  if (path === 'auth/login' && req.method === 'POST') {
    if (!(await checkAuthRateLimit(req))) return error(res, 429, 'Too many login attempts. Please wait a moment.');
    return login(req, res, true);
  }
  if (path === 'auth/me' && req.method === 'GET') {
    const claims = await requireUser(req, res, true);
    if (!claims) return;
    return send(res, 200, { userName: claims.name || 'admin', authenticated: true });
  }

  const claims = await requireUser(req, res, true);
  if (!claims) return;
  if (path === 'users' && req.method === 'GET') {
    const result = await getPool().query(
      `SELECT "Id" AS id, "FullName" AS "fullName", "Email" AS email, "IsActive" AS "isActive",
         "CreatedAtUtc" AS "createdAtUtc", "ExpiresAtUtc" AS "expiresAtUtc",
         ("ExpiresAtUtc" <= NOW()) AS "isExpired"
       FROM "RestaurantUsers" ORDER BY "CreatedAtUtc" DESC LIMIT 500`,
    );
    return send(res, 200, result.rows);
  }

  const updateMatch = /^users\/([^/]+)$/.exec(path);
  if (updateMatch && req.method === 'PATCH') {
    const id = updateMatch[1];
    if (!isValidGuid(id)) return error(res, 404, 'Restaurant user was not found.');
    const body = readBody(req);
    const expiresAt = typeof body?.expiresAtUtc === 'string' ? new Date(body.expiresAtUtc) : new Date(Number.NaN);
    if (!Number.isFinite(expiresAt.getTime()) || typeof body?.isActive !== 'boolean') {
      return error(res, 400, 'Provide a valid expiry date and active status.');
    }
    const result = await getPool().query(
      `UPDATE "RestaurantUsers" SET "ExpiresAtUtc" = $1, "IsActive" = $2
       WHERE "Id" = $3
       RETURNING "Id" AS id, "FullName" AS "fullName", "Email" AS email, "IsActive" AS "isActive",
         "CreatedAtUtc" AS "createdAtUtc", "ExpiresAtUtc" AS "expiresAtUtc"`,
      [expiresAt, body.isActive, id],
    );
    if (!result.rowCount) return error(res, 404, 'Restaurant user was not found.');
    return send(res, 200, {
      message: 'Restaurant account updated.',
      user: userResponse(result.rows[0]),
      updatedBy: claims.id,
    });
  }
  return error(res, 404, 'API endpoint was not found.');
}

const ALLOWED_ORIGINS = new Set([
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
  'http://localhost:5173',
  'https://devdukaan.in',
  'https://www.devdukaan.in',
]);

function applyCors(req, res) {
  const origin = req.headers?.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
}

export async function handleRestaurantApi(req, res, namespace, pathOverride) {
  applyCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  const path = pathOverride ||
    (Array.isArray(req.query.path) ? req.query.path.join('/') : String(req.query.path || ''));
  try {
    if (namespace === 'admin') {
      return await handleAdmin(req, res, path);
    }
    if (path.startsWith('admin/')) {
      return await handleAdmin(req, res, path.slice('admin/'.length));
    }
    return await handleRestaurant(req, res, path);
  } catch (cause) {
    console.error('Restaurant API request failed:', cause);
    const message = cause.message === 'DATABASE_URL is not configured.'
      ? 'Restaurant API database is not configured.'
      : 'Request could not be completed. Check the API database configuration.';
    return error(res, 500, message);
  }
}

// Daily briefing at each owner's chosen hour (India time) and their enabled automation rules.
export async function runScheduledTasks(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(now));
  const owners = await getPool().query(
    `SELECT s."OwnerId" AS id, s."BriefingHour" AS "briefingHour", s."BriefingLanguage" AS language,
       EXISTS (SELECT 1 FROM "RestaurantBriefings" b WHERE b."OwnerId" = s."OwnerId"
         AND b."BriefingDate" = (NOW() AT TIME ZONE 'Asia/Kolkata')::date) AS "hasBriefing"
     FROM "RestaurantSettings" s JOIN "RestaurantUsers" u ON u."Id" = s."OwnerId"
     WHERE s."AiEnabled" AND u."IsActive" AND u."ExpiresAtUtc" > NOW()`,
  );
  const done = { owners: owners.rowCount, briefings: 0, automationLogs: 0, failed: 0 };
  for (const owner of owners.rows) {
    try {
      if (!owner.hasBriefing && hour >= (owner.briefingHour ?? 8)) {
        await transaction(db => generateBriefing(db, owner.id));
        done.briefings += 1;
      }
      const run = await transaction(db => runAutomations(db, owner.id, { scheduled: true }));
      done.automationLogs += run.results.length;
    } catch (cause) {
      done.failed += 1;
      console.error(`Scheduled tasks failed for owner ${owner.id}:`, cause.message);
    }
  }
  return done;
}
