import type { NextFunction, Request, Response } from "express";

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

interface Record {
  failures: number;
  firstFailureAt: number;
}

// In memory on purpose: one process per customer install. A restart clears it.
const attempts = new Map<string, Record>();

function keyFor(req: Request): string {
  const email = String(req.body?.email || "").toLowerCase();
  return `${req.ip}|${email}`;
}

function current(key: string): Record | undefined {
  const entry = attempts.get(key);

  if (entry && Date.now() - entry.firstFailureAt > WINDOW_MS) {
    attempts.delete(key);
    return undefined;
  }

  return entry;
}

export function loginRateLimit(
  req: Request,
  res: Response,
  next: NextFunction
) {
  const entry = current(keyFor(req));

  if (entry && entry.failures >= MAX_FAILURES) {
    const retryMinutes = Math.ceil(
      (entry.firstFailureAt + WINDOW_MS - Date.now()) / 60000
    );

    return res.status(429).json({
      success: false,
      message: `Too many failed attempts. Try again in ${retryMinutes} minute(s).`,
    });
  }

  next();
}

export function recordLoginFailure(req: Request) {
  const key = keyFor(req);
  const entry = current(key);

  if (entry) {
    entry.failures += 1;
  } else {
    attempts.set(key, { failures: 1, firstFailureAt: Date.now() });
  }
}

export function clearLoginFailures(req: Request) {
  attempts.delete(keyFor(req));
}
