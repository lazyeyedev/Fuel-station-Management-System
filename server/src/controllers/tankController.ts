import type { Request, Response } from "express";

import {
  addDelivery,
  getDeliveries,
  getShiftTanks,
  getTankLevels,
  removeDelivery,
  saveTankDips,
  type DeliveryInput,
} from "../services/tankService";
import { HttpError } from "../utils/httpError";

const MAX = 1_000_000_000;
const isAmount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < MAX;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function bad(res: Response, message: string) {
  return res.status(400).json({ success: false, message });
}

async function run(res: Response, fallback: string, work: () => Promise<unknown>) {
  try {
    res.json({ success: true, data: await work() });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error(fallback, error);
    res.status(500).json({ success: false, message: fallback });
  }
}

const idOf = (v: unknown) => (Number.isInteger(Number(v)) ? Number(v) : null);

export async function showShiftTanks(req: Request, res: Response) {
  const shiftId = idOf(req.params.id);
  if (shiftId === null) return bad(res, "Invalid shift ID");
  await run(res, "Failed to load the tanks", () => getShiftTanks(shiftId));
}

export async function updateShiftTanks(req: Request, res: Response) {
  const shiftId = idOf(req.params.id);
  if (shiftId === null) return bad(res, "Invalid shift ID");

  const raw = req.body?.dips;
  if (!Array.isArray(raw) || raw.length === 0) return bad(res, "Enter at least one dip");

  for (const d of raw) {
    if (!d || !Number.isInteger(d.tankId) || !isAmount(d.opening) || !isAmount(d.dip)) {
      return bad(res, "Litres must be numbers of zero or more");
    }
  }

  if (new Set(raw.map((d: { tankId: number }) => d.tankId)).size !== raw.length) {
    return bad(res, "Each tank can only be entered once");
  }

  await run(res, "Failed to save the dips", () =>
    saveTankDips(
      shiftId,
      raw.map((d: { tankId: number; opening: number; dip: number }) => ({ tankId: d.tankId, opening: d.opening, dip: d.dip })),
      req.user!
    )
  );
}

export async function listDeliveries(req: Request, res: Response) {
  const shiftId = idOf(req.params.id);
  if (shiftId === null) return bad(res, "Invalid shift ID");
  await run(res, "Failed to load the deliveries", () => getDeliveries(shiftId));
}

export async function createDelivery(req: Request, res: Response) {
  const shiftId = idOf(req.params.id);
  if (shiftId === null) return bad(res, "Invalid shift ID");

  const b = req.body ?? {};
  const supplierName = text(b.supplierName, 150);
  const waybillNumber = text(b.waybillNumber, 100);
  const receivedAt = text(b.receivedAt, 20);

  if (!supplierName) return bad(res, "Enter the supplier");
  if (!waybillNumber) return bad(res, "Enter the waybill number");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(receivedAt) || Number.isNaN(new Date(receivedAt).getTime())) {
    return bad(res, "Enter when the fuel was received");
  }

  if (!Array.isArray(b.items) || b.items.length === 0) return bad(res, "Add at least one tank");
  if (b.items.length > 30) return bad(res, "Too many tanks in one delivery");

  const items: DeliveryInput["items"] = [];

  for (const i of b.items) {
    const cost = i?.costPerLitre ?? 0;
    if (!i || !Number.isInteger(i.tankId) || !isAmount(i.litresOrdered) || !isAmount(i.litresReceived) || !isAmount(cost)) {
      return bad(res, "Litres and cost must be numbers of zero or more");
    }
    if (i.litresReceived === 0) return bad(res, "Enter the litres received for each tank");
    items.push({ tankId: i.tankId, litresOrdered: i.litresOrdered, litresReceived: i.litresReceived, costPerLitre: cost });
  }

  await run(res, "Failed to record the delivery", () =>
    addDelivery(
      shiftId,
      {
        supplierName,
        waybillNumber,
        receivedAt,
        vehicleNumber: text(b.vehicleNumber, 50),
        driverName: text(b.driverName, 150),
        notes: text(b.notes, 2000),
        items,
      },
      req.user!.id
    )
  );
}

export async function deleteDelivery(req: Request, res: Response) {
  const shiftId = idOf(req.params.id);
  const deliveryId = idOf(req.params.deliveryId);
  if (shiftId === null || deliveryId === null) return bad(res, "Invalid ID");
  await run(res, "Failed to remove the delivery", () => removeDelivery(shiftId, deliveryId));
}

export async function tankLevels(req: Request, res: Response) {
  const stationId = idOf(req.query.stationId);
  if (stationId === null) return bad(res, "stationId is required");
  await run(res, "Failed to load tank levels", () => getTankLevels(stationId));
}
