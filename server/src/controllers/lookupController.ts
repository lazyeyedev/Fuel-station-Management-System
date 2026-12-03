import type { Request, Response } from "express";

import { getNotifications } from "../services/notificationService";
import { search } from "../services/searchService";

const idOf = (v: unknown) => (Number.isInteger(Number(v)) && v !== "" && v !== undefined ? Number(v) : null);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

async function run(res: Response, fallback: string, work: () => Promise<unknown>) {
  try {
    res.json({ success: true, data: await work() });
  } catch (error) {
    console.error(fallback, error);
    res.status(500).json({ success: false, message: fallback });
  }
}

/** GET /api/search?stationId=1&q=kofi */
export async function searchAll(req: Request, res: Response) {
  const stationId = idOf(req.query.stationId);
  if (stationId === null) return res.status(400).json({ success: false, message: "stationId is required" });
  const q = typeof req.query.q === "string" ? req.query.q : "";
  const canSeeStaff = req.user!.role === "ADMIN" || req.user!.role === "MANAGER";
  await run(res, "Search failed", () => search(stationId, q, canSeeStaff));
}

/** GET /api/notifications?stationId=1&today=2026-12-03 (today = the device's own date) */
export async function notifications(req: Request, res: Response) {
  const stationId = idOf(req.query.stationId);
  if (stationId === null) return res.status(400).json({ success: false, message: "stationId is required" });
  const today = isDate(req.query.today) ? req.query.today : new Date().toISOString().slice(0, 10);
  await run(res, "Could not load alerts", () => getNotifications(stationId, req.user!.role, today));
}
