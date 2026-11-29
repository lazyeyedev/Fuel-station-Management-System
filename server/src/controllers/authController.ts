import type { Request, Response } from "express";

import {
  authenticate,
  createFirstAdmin,
  needsSetup,
  signToken,
} from "../services/authService";
import {
  clearLoginFailures,
  recordLoginFailure,
} from "../middleware/loginRateLimit";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores anything past 72 bytes

function validatePassword(password: unknown): string | null {
  if (typeof password !== "string") return "Password is required";

  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  }

  if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
    return "Password is too long";
  }

  return null;
}

export async function authStatus(_req: Request, res: Response) {
  try {
    res.json({ success: true, data: { needsSetup: await needsSetup() } });
  } catch (error) {
    console.error("Auth status failed:", error);
    res.status(500).json({
      success: false,
      message: "Could not check the system status",
    });
  }
}

export async function setupAdmin(req: Request, res: Response) {
  try {
    const fullName = String(req.body?.fullName || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = req.body?.password;

    if (!fullName) {
      return res
        .status(400)
        .json({ success: false, message: "Full name is required" });
    }

    if (!EMAIL_PATTERN.test(email)) {
      return res
        .status(400)
        .json({ success: false, message: "Enter a valid email address" });
    }

    const passwordProblem = validatePassword(password);
    if (passwordProblem) {
      return res
        .status(400)
        .json({ success: false, message: passwordProblem });
    }

    const user = await createFirstAdmin({ fullName, email, password });

    if (!user) {
      return res.status(409).json({
        success: false,
        message: "Setup has already been completed. Please sign in.",
      });
    }

    res.status(201).json({
      success: true,
      data: { token: signToken(user), user },
    });
  } catch (error) {
    console.error("Setup failed:", error);
    res
      .status(500)
      .json({ success: false, message: "Could not create the account" });
  }
}

export async function login(req: Request, res: Response) {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = req.body?.password;

    if (!email || typeof password !== "string" || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const user = await authenticate(email, password);

    if (!user) {
      recordLoginFailure(req);

      // Same message whether the email or the password was wrong
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    clearLoginFailures(req);

    res.json({
      success: true,
      data: { token: signToken(user), user },
    });
  } catch (error) {
    console.error("Login failed:", error);
    res.status(500).json({ success: false, message: "Could not sign in" });
  }
}

export function me(req: Request, res: Response) {
  res.json({ success: true, data: { user: req.user } });
}
