import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

import pool from "../config/database";
import { getJwtSecret } from "../config/env";

const BCRYPT_ROUNDS = 12;
const TOKEN_LIFETIME = "12h";

export type UserRole =
  | "ADMIN"
  | "MANAGER"
  | "SUPERVISOR"
  | "ATTENDANT"
  | "ACCOUNTANT";

export interface AuthUser {
  id: number;
  fullName: string;
  email: string;
  role: UserRole;
  stationId: number | null;
  /** Signed in with a temporary password: must choose their own before using the app */
  mustChangePassword: boolean;
}

interface UserRow extends RowDataPacket {
  id: number;
  station_id: number | null;
  full_name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  active: number;
  must_change_password: number;
  token_version: number;
}

function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    stationId: row.station_id,
    mustChangePassword: Boolean(row.must_change_password),
  };
}

/* ---------- passwords ---------- */

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

// A real hash of a random string. Compared against when the email is unknown,
// so "no such user" and "wrong password" take the same time to answer.
const DUMMY_HASH = bcrypt.hashSync(
  `not-a-real-password-${Math.random()}`,
  BCRYPT_ROUNDS
);

/* ---------- tokens ---------- */

export function signToken(user: AuthUser, tokenVersion: number): string {
  return jwt.sign({ role: user.role, ver: tokenVersion }, getJwtSecret(), {
    algorithm: "HS256",
    subject: String(user.id),
    expiresIn: TOKEN_LIFETIME,
  });
}

/** Returns the user id and session version inside a valid token, or null if the token is bad or expired. */
export function readToken(token: string): { id: number; ver: number } | null {
  try {
    const payload = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });

    if (typeof payload === "string" || !payload.sub) return null;

    const id = Number(payload.sub);
    // Tokens issued before versions existed count as version 0
    const ver = typeof payload.ver === "number" ? payload.ver : 0;
    return Number.isInteger(id) ? { id, ver } : null;
  } catch {
    return null;
  }
}

/* ---------- users ---------- */

export async function needsSetup(): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM users"
  );

  return Number(rows[0].n) === 0;
}

/**
 * Creates the first administrator, but only if no user exists yet. The check
 * and the insert are one statement, so two simultaneous requests cannot both win.
 * Returns null when setup was already done.
 */
export async function createFirstAdmin(data: {
  fullName: string;
  email: string;
  password: string;
}): Promise<AuthUser | null> {
  const passwordHash = await hashPassword(data.password);

  const [result] = await pool.query<ResultSetHeader>(
    `
      INSERT INTO users (station_id, full_name, email, password_hash, role)
      SELECT (SELECT id FROM stations ORDER BY id LIMIT 1), ?, ?, ?, 'ADMIN'
      FROM DUAL
      WHERE NOT EXISTS (SELECT 1 FROM users)
    `,
    [data.fullName, data.email, passwordHash]
  );

  if (result.affectedRows === 0) return null;

  // Creating the account signs them straight in
  await pool.query("UPDATE users SET last_login_at = NOW() WHERE id = ?", [result.insertId]);

  const user = await getActiveUserById(result.insertId);
  return user;
}

export async function getActiveUserById(
  id: number
): Promise<AuthUser | null> {
  const record = await getActiveUserRecord(id);
  return record ? record.user : null;
}

/** The user plus the session version their tokens must carry */
export async function getActiveUserRecord(
  id: number
): Promise<{ user: AuthUser; tokenVersion: number } | null> {
  const [rows] = await pool.query<UserRow[]>(
    "SELECT * FROM users WHERE id = ? AND active = 1",
    [id]
  );

  return rows.length
    ? { user: toAuthUser(rows[0]), tokenVersion: Number(rows[0].token_version) }
    : null;
}

/** A fresh token for a user, carrying their current session version */
export async function issueToken(userId: number): Promise<{ token: string; user: AuthUser } | null> {
  const record = await getActiveUserRecord(userId);
  if (!record) return null;
  return { token: signToken(record.user, record.tokenVersion), user: record.user };
}

/**
 * Changes a user's own password. Signs them out on every other device and
 * returns a new token for this one.
 */
export async function changeOwnPassword(
  userId: number,
  currentPassword: string,
  newPassword: string
): Promise<{ token: string; user: AuthUser } | "wrong-password" | "same-password"> {
  const [rows] = await pool.query<UserRow[]>(
    "SELECT * FROM users WHERE id = ? AND active = 1",
    [userId]
  );
  const row = rows[0];

  if (!row || !(await bcrypt.compare(currentPassword, row.password_hash))) {
    return "wrong-password";
  }

  if (await bcrypt.compare(newPassword, row.password_hash)) {
    return "same-password";
  }

  await pool.query(
    `UPDATE users
        SET password_hash = ?, must_change_password = 0, token_version = token_version + 1
      WHERE id = ?`,
    [await hashPassword(newPassword), userId]
  );

  return (await issueToken(userId))!;
}

/** Checks email and password. Returns the user, or null for any failure. */
export async function authenticate(
  email: string,
  password: string
): Promise<AuthUser | null> {
  const [rows] = await pool.query<UserRow[]>(
    "SELECT * FROM users WHERE email = ? AND active = 1",
    [email]
  );

  const row = rows[0];
  const matches = await bcrypt.compare(
    password,
    row ? row.password_hash : DUMMY_HASH
  );

  if (!row || !matches) return null;

  await pool.query("UPDATE users SET last_login_at = NOW() WHERE id = ?", [
    row.id,
  ]);

  return toAuthUser(row);
}
