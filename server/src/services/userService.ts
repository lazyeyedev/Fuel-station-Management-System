import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

import pool from "../config/database";
import { HttpError } from "../utils/httpError";
import { hashPassword, type UserRole } from "./authService";

export const ROLES: UserRole[] = ["ADMIN", "MANAGER", "SUPERVISOR", "ACCOUNTANT", "ATTENDANT"];

/** Roles a manager may create and look after. Only an admin handles admins and managers. */
const MANAGER_CAN_MANAGE: UserRole[] = ["SUPERVISOR", "ACCOUNTANT", "ATTENDANT"];

export interface Actor {
  id: number;
  role: UserRole;
  stationId: number | null;
}

function canManage(actor: Actor, role: UserRole): boolean {
  return actor.role === "ADMIN" || (actor.role === "MANAGER" && MANAGER_CAN_MANAGE.includes(role));
}

export function rolesAssignableBy(actor: Actor): UserRole[] {
  return actor.role === "ADMIN" ? ROLES : MANAGER_CAN_MANAGE;
}

function toUser(r: RowDataPacket) {
  return {
    id: Number(r.id),
    fullName: r.full_name as string,
    email: r.email as string,
    role: r.role as UserRole,
    active: Boolean(r.active),
    mustChangePassword: Boolean(r.must_change_password),
    lastLoginAt: (r.last_login_at_text as string | null) ?? null,
    createdAt: r.created_at_text as string,
  };
}

const SELECT_USER = `
  SELECT id, full_name, email, role, active, must_change_password,
         DATE_FORMAT(last_login_at, '%Y-%m-%dT%H:%i') AS last_login_at_text,
         DATE_FORMAT(created_at, '%Y-%m-%dT%H:%i') AS created_at_text
  FROM users
`;

export async function listUsers() {
  const [rows] = await pool.query<RowDataPacket[]>(
    `${SELECT_USER} ORDER BY active DESC, FIELD(role, 'ADMIN','MANAGER','SUPERVISOR','ACCOUNTANT','ATTENDANT'), full_name`
  );
  return rows.map(toUser);
}

async function getUser(id: number) {
  const [rows] = await pool.query<RowDataPacket[]>(`${SELECT_USER} WHERE id = ?`, [id]);
  if (rows.length === 0) throw new HttpError("User not found", 404);
  return toUser(rows[0]);
}

async function activeAdminCount(): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM users WHERE role = 'ADMIN' AND active = 1"
  );
  return Number(rows[0].n);
}

function duplicateEmail(error: unknown, email: string) {
  if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
    return new HttpError(`There is already an account for ${email}.`, 409);
  }
  return error;
}

export async function createUser(
  actor: Actor,
  input: { fullName: string; email: string; role: UserRole; password: string }
) {
  if (!canManage(actor, input.role)) {
    throw new HttpError("You cannot create an account with that role.", 403);
  }

  try {
    const [result] = await pool.query<ResultSetHeader>(
      `INSERT INTO users (station_id, full_name, email, password_hash, role, active, must_change_password)
       VALUES (?, ?, ?, ?, ?, 1, 1)`,
      [actor.stationId, input.fullName, input.email, await hashPassword(input.password), input.role]
    );
    return getUser(result.insertId);
  } catch (error) {
    throw duplicateEmail(error, input.email);
  }
}

export async function updateUser(
  actor: Actor,
  id: number,
  input: { fullName: string; email: string; role: UserRole; active: boolean }
) {
  const existing = await getUser(id);

  // Must be allowed to handle both who they are now and who they would become
  if (!canManage(actor, existing.role) || !canManage(actor, input.role)) {
    throw new HttpError("You cannot change that account.", 403);
  }

  if (id === actor.id) {
    if (!input.active) throw new HttpError("You cannot switch off your own account.");
    if (input.role !== existing.role) throw new HttpError("You cannot change your own role.");
  }

  const losingAdmin = existing.role === "ADMIN" && existing.active && (input.role !== "ADMIN" || !input.active);
  if (losingAdmin && (await activeAdminCount()) <= 1) {
    throw new HttpError("This is the only administrator. Make someone else an administrator first.", 409);
  }

  try {
    await pool.query(
      // Switching an account off, or changing its role, also ends its current sessions.
      // token_version is set FIRST: MySQL applies SET left to right, so later
      // assignments would otherwise hide the old role and active values.
      `UPDATE users
          SET token_version = token_version + IF(active <> ? OR role <> ?, 1, 0),
              full_name = ?, email = ?, role = ?, active = ?
        WHERE id = ?`,
      [input.active ? 1 : 0, input.role, input.fullName, input.email, input.role, input.active ? 1 : 0, id]
    );
  } catch (error) {
    throw duplicateEmail(error, input.email);
  }

  return getUser(id);
}

/** Sets a temporary password, signs the user out everywhere, and makes them choose a new one */
export async function resetPassword(actor: Actor, id: number, password: string) {
  const existing = await getUser(id);

  if (!canManage(actor, existing.role)) {
    throw new HttpError("You cannot reset that account's password.", 403);
  }

  if (id === actor.id) {
    throw new HttpError("Use My account to change your own password.");
  }

  await pool.query(
    `UPDATE users
        SET password_hash = ?, must_change_password = 1, token_version = token_version + 1
      WHERE id = ?`,
    [await hashPassword(password), id]
  );

  return getUser(id);
}
