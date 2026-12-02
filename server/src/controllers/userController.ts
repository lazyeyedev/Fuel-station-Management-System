import type { Request, Response } from "express";

import {
  ROLES,
  createUser,
  listUsers,
  resetPassword,
  rolesAssignableBy,
  updateUser,
} from "../services/userService";
import type { UserRole } from "../services/authService";
import { HttpError } from "../utils/httpError";
import { EMAIL_PATTERN, validatePassword } from "../utils/password";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function bad(res: Response, message: string) {
  return res.status(400).json({ success: false, message });
}

async function run(res: Response, fallback: string, work: () => Promise<unknown>, status = 200) {
  try {
    res.status(status).json({ success: true, data: await work() });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error(fallback, error);
    res.status(500).json({ success: false, message: fallback });
  }
}

function details(body: Record<string, unknown>) {
  const fullName = text(body.fullName, 150);
  const email = text(body.email, 150).toLowerCase();
  const role = body.role as UserRole;

  if (!fullName) return "Enter the person's name";
  if (!EMAIL_PATTERN.test(email)) return "Enter a valid email address";
  if (!ROLES.includes(role)) return "Choose a role";

  return { fullName, email, role };
}

const actorOf = (req: Request) => ({
  id: req.user!.id,
  role: req.user!.role,
  stationId: req.user!.stationId,
});

export async function list(req: Request, res: Response) {
  await run(res, "Failed to load users", async () => ({
    users: await listUsers(),
    assignableRoles: rolesAssignableBy(actorOf(req)),
  }));
}

export async function create(req: Request, res: Response) {
  const d = details(req.body ?? {});
  if (typeof d === "string") return bad(res, d);

  const problem = validatePassword(req.body?.password);
  if (problem) return bad(res, `Temporary password: ${problem.toLowerCase()}`);

  await run(res, "Failed to create the account", () => createUser(actorOf(req), { ...d, password: req.body.password }), 201);
}

export async function update(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return bad(res, "Invalid user");

  const d = details(req.body ?? {});
  if (typeof d === "string") return bad(res, d);
  if (typeof req.body?.active !== "boolean") return bad(res, "Say whether the account is active");

  await run(res, "Failed to update the account", () => updateUser(actorOf(req), id, { ...d, active: req.body.active }));
}

export async function reset(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return bad(res, "Invalid user");

  const problem = validatePassword(req.body?.password);
  if (problem) return bad(res, `Temporary password: ${problem.toLowerCase()}`);

  await run(res, "Failed to reset the password", () => resetPassword(actorOf(req), id, req.body.password));
}
