import type { Request, Response } from "express";

import { rangeReport, shiftReport } from "../services/reportService";
import { HttpError } from "../utils/httpError";

const isDate = (v: unknown): v is string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};

const MAX_DAYS = 366;

async function run(res: Response, work: () => Promise<unknown>) {
  try {
    res.json({ success: true, data: await work() });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error("Report failed:", error);
    res.status(500).json({ success: false, message: "Failed to build the report" });
  }
}

export async function showShiftReport(req: Request, res: Response) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: "Invalid shift ID" });
  await run(res, () => shiftReport(id));
}

export async function showRangeReport(req: Request, res: Response) {
  const stationId = Number(req.query.stationId);
  const { from, to } = req.query;

  if (!Number.isInteger(stationId)) {
    return res.status(400).json({ success: false, message: "stationId is required" });
  }
  if (!isDate(from) || !isDate(to)) {
    return res.status(400).json({ success: false, message: "Choose a start and end date" });
  }
  if (from > to) {
    return res.status(400).json({ success: false, message: "The start date is after the end date" });
  }

  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;
  if (days > MAX_DAYS) {
    return res.status(400).json({ success: false, message: "Choose a period of one year or less" });
  }

  await run(res, () => rangeReport(String(req.params.type), { stationId, from, to }));
}
