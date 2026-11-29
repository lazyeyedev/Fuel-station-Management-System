import { Request, Response } from "express";

import {
  getShifts,
  getShiftById,
  getShiftAssignments,
  getShiftOptions,
  createShift,
} from "../services/shiftService";
import {
  getDailySales,
  getShiftReadings,
  saveShiftReadings,
  type ReadingInput,
} from "../services/readingService";
import { HttpError } from "../utils/httpError";

export async function listShifts(req: Request, res: Response) {
  try {
    const stationId = req.query.stationId
      ? Number(req.query.stationId)
      : undefined;

    const shifts = await getShifts(stationId);

    res.json({
      success: true,
      data: shifts,
    });
  } catch (error) {
    console.error("Error fetching shifts:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch shifts",
    });
  }
}

export async function showShift(req: Request, res: Response) {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid shift ID",
      });
    }

    const shift = await getShiftById(id);

    if (!Array.isArray(shift) || shift.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Shift not found",
      });
    }

    res.json({
      success: true,
      data: shift[0],
    });
  } catch (error) {
    console.error("Error fetching shift:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch shift",
    });
  }
}

export async function listShiftAssignments(
  req: Request,
  res: Response
) {
  try {
    const shiftId = Number(req.params.id);

    if (!Number.isInteger(shiftId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid shift ID",
      });
    }

    const assignments = await getShiftAssignments(shiftId);

    res.json({
      success: true,
      data: assignments,
    });
  } catch (error) {
    console.error("Error fetching shift assignments:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch shift assignments",
    });
  }
}

export async function shiftOptions(req: Request, res: Response) {
  try {
    const stationId = Number(req.params.stationId);

    if (!Number.isInteger(stationId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid station ID",
      });
    }

    const options = await getShiftOptions(stationId);

    res.json({
      success: true,
      data: options,
    });
  } catch (error) {
    console.error("Error fetching shift options:", error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch shift options",
    });
  }
}

export async function createNewShift(
  req: Request,
  res: Response
) {
  try {
    const {
      stationId,
      shiftDate,
      shiftType,
      managerId,
      assignments,
    } = req.body;

    if (!stationId || !shiftDate || !shiftType) {
      return res.status(400).json({
        success: false,
        message: "Station, date and shift type are required",
      });
    }

    const validShiftTypes = [
      "MORNING",
      "AFTERNOON",
      "NIGHT",
    ];

    if (!validShiftTypes.includes(shiftType)) {
      return res.status(400).json({
        success: false,
        message: "Invalid shift type",
      });
    }

    if (typeof shiftDate !== "string" || !isValidDate(shiftDate)) {
      return res.status(400).json({
        success: false,
        message: "Invalid shift date",
      });
    }

    const validAssignments =
      Array.isArray(assignments) &&
      assignments.every(
        (a) =>
          a &&
          Number.isInteger(Number(a.nozzleId)) &&
          Number.isInteger(Number(a.attendantId))
      );

    if (!validAssignments) {
      return res.status(400).json({
        success: false,
        message: "Assignments must be a list of nozzles and attendants",
      });
    }

    void managerId; // the signed-in user who creates the shift is recorded instead

    const shiftId = await createShift({
      stationId: Number(stationId),
      shiftDate,
      shiftType,
      managerId: req.user?.id ?? null,
      assignments: assignments.map((a: { nozzleId: unknown; attendantId: unknown }) => ({
        nozzleId: Number(a.nozzleId),
        attendantId: Number(a.attendantId),
      })),
    });

    res.status(201).json({
      success: true,
      message: "Shift created successfully",
      data: {
        id: shiftId,
      },
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }

    console.error("Error creating shift:", error);

    res.status(500).json({
      success: false,
      message: "Failed to create shift",
    });
  }
}

/* =========================
   READINGS
========================= */

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

function sendError(res: Response, error: unknown, fallback: string) {
  if (error instanceof HttpError) {
    return res.status(error.status).json({ success: false, message: error.message });
  }

  console.error(fallback, error);
  res.status(500).json({ success: false, message: fallback });
}

const MAX_READING = 1_000_000_000;

function isReading(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v < MAX_READING;
}

export async function showShiftReadings(req: Request, res: Response) {
  const shiftId = Number(req.params.id);

  if (!Number.isInteger(shiftId)) {
    return res.status(400).json({ success: false, message: "Invalid shift ID" });
  }

  try {
    res.json({ success: true, data: await getShiftReadings(shiftId) });
  } catch (error) {
    sendError(res, error, "Failed to load the shift readings");
  }
}

export async function updateShiftReadings(req: Request, res: Response) {
  const shiftId = Number(req.params.id);

  if (!Number.isInteger(shiftId)) {
    return res.status(400).json({ success: false, message: "Invalid shift ID" });
  }

  const raw = req.body?.readings;

  if (!Array.isArray(raw) || raw.length === 0) {
    return res.status(400).json({ success: false, message: "Enter at least one closing reading" });
  }

  const readings: ReadingInput[] = [];

  for (const r of raw) {
    const testLitres = r?.testLitres ?? 0;

    if (
      !r ||
      !Number.isInteger(r.nozzleId) ||
      !isReading(r.opening) ||
      !isReading(r.closing) ||
      !isReading(testLitres)
    ) {
      return res.status(400).json({
        success: false,
        message: "Readings must be numbers of zero or more",
      });
    }

    readings.push({
      nozzleId: r.nozzleId,
      opening: r.opening,
      closing: r.closing,
      testLitres,
    });
  }

  if (new Set(readings.map((r) => r.nozzleId)).size !== readings.length) {
    return res.status(400).json({ success: false, message: "Each nozzle can only be entered once" });
  }

  try {
    const data = await saveShiftReadings(shiftId, readings, req.user!);
    res.json({ success: true, data });
  } catch (error) {
    sendError(res, error, "Failed to save the readings");
  }
}

export async function dailySales(req: Request, res: Response) {
  const stationId = Number(req.query.stationId);
  const date = String(req.query.date || "");

  if (!Number.isInteger(stationId) || !isValidDate(date)) {
    return res.status(400).json({ success: false, message: "stationId and date (YYYY-MM-DD) are required" });
  }

  try {
    res.json({ success: true, data: await getDailySales(stationId, date) });
  } catch (error) {
    sendError(res, error, "Failed to load the day's sales");
  }
}
