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
}

interface UserRow extends RowDataPacket {
  id: number;
  station_id: number | null;
  full_name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  active: number;
}

function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    role: row.role,
    stationId: row.station_id,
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

export function signToken(user: AuthUser): string {
  return jwt.sign({ role: user.role }, getJwtSecret(), {
    algorithm: "HS256",
    subject: String(user.id),
    expiresIn: TOKEN_LIFETIME,
  });
}

/** Returns the user id inside a valid token, or null if the token is bad or expired. */
export function readToken(token: string): number | null {
  try {
    const payload = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });

    if (typeof payload === "string" || !payload.sub) return null;

    const id = Number(payload.sub);
    return Number.isInteger(id) ? id : null;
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

  const user = await getActiveUserById(result.insertId);
  return user;
}

export async function getActiveUserById(
  id: number
): Promise<AuthUser | null> {
  const [rows] = await pool.query<UserRow[]>(
    "SELECT * FROM users WHERE id = ? AND active = 1",
    [id]
  );

  return rows.length ? toAuthUser(rows[0]) : null;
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
