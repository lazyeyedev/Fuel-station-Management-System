import type { NextFunction, Request, Response } from "express";

import type { UserRole } from "../services/authService";

/** Use after requireAuth. Lets the request through only for the listed roles. */
export function requireRole(...allowed: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !allowed.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to do that",
      });
    }

    next();
  };
}
