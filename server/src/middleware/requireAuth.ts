import type { NextFunction, Request, Response } from "express";

import {
  getActiveUserRecord,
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

    const claims = readToken(token);
    if (claims === null) return deny(res);

    // Checked on every request so a deactivated user is locked out immediately,
    // not when their token eventually expires. A password reset or change bumps
    // the version, which signs out every older token.
    const record = await getActiveUserRecord(claims.id);
    if (!record || record.tokenVersion !== claims.ver) return deny(res);

    // Someone on a temporary password may only see who they are and change it
    const allowedBeforeChange = ["/api/auth/me", "/api/auth/change-password"];
    if (record.user.mustChangePassword && !allowedBeforeChange.includes(req.originalUrl.split("?")[0])) {
      return res.status(403).json({
        success: false,
        message: "Choose a new password before continuing",
      });
    }

    req.user = record.user;
    next();
  } catch (error) {
    console.error("Auth check failed:", error);
    res.status(500).json({
      success: false,
      message: "Could not verify your sign-in",
    });
  }
}
