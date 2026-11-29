import type { NextFunction, Request, Response } from "express";

import {
  getActiveUserById,
  readToken,
  type AuthUser,
} from "../services/authService";

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function deny(res: Response) {
  res.status(401).json({
    success: false,
    message: "Please sign in to continue",
  });
}

/** Blocks the request unless it carries a valid token for an active user. */
export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const header = req.headers.authorization || "";
    const [scheme, token] = header.split(" ");

    if (scheme !== "Bearer" || !token) return deny(res);

    const userId = readToken(token);
    if (userId === null) return deny(res);

    // Checked on every request so a deactivated user is locked out immediately,
    // not when their token eventually expires.
    const user = await getActiveUserById(userId);
    if (!user) return deny(res);

    req.user = user;
    next();
  } catch (error) {
    console.error("Auth check failed:", error);
    res.status(500).json({
      success: false,
      message: "Could not verify your sign-in",
    });
  }
}
