import { Buffer } from 'node:buffer';
import bcrypt from 'bcryptjs';
import process from 'node:process';
import pg from 'pg';

const { Pool } = pg;
const userName = process.env.INITIAL_ADMIN_USERNAME?.trim();
const email = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.INITIAL_ADMIN_PASSWORD;

if (!process.env.DATABASE_URL || !userName || !email || !password) {
  throw new Error('Set DATABASE_URL, INITIAL_ADMIN_USERNAME, INITIAL_ADMIN_EMAIL, and INITIAL_ADMIN_PASSWORD.');
}
if (userName.length > 64 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
  throw new Error('Admin username must be at most 64 characters, email valid, and password 12-72 UTF-8 bytes.');
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
try {
  const existing = await pool.query('SELECT 1 FROM "AdminUsers" LIMIT 1');
  if (existing.rowCount) {
    throw new Error('An administrator already exists; refusing to overwrite or add another.');
  }
  await pool.query(
    `INSERT INTO "AdminUsers" ("UserName", "Email", "PasswordHash", "IsActive", "CreatedAtUtc", "UpdatedAtUtc")
     VALUES ($1, $2, $3, TRUE, NOW(), NOW())`,
    [userName, email, await bcrypt.hash(password, 12)],
  );
  console.log('Initial restaurant administrator created.');
} finally {
  await pool.end();
}
