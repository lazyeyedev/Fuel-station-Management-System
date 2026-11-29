import type { Request, Response } from "express";

import {
  EXPENSE_CATEGORIES,
  addDeposit,
  addExpense,
  closeShift,
  getReconciliation,
  removeDeposit,
  removeExpense,
  reopenShift,
  savePayments,
  type AttendantPayments,
} from "../services/settlementService";
import { HttpError } from "../utils/httpError";

const MAX_MONEY = 10_000_000_000;

const isMoney = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v < MAX_MONEY;

const isDate = (v: unknown): v is string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
};

const text = (v: unknown, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

function shiftIdOf(req: Request): number | null {
  const id = Number(req.params.id);
  return Number.isInteger(id) ? id : null;
}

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

export async function showReconciliation(req: Request, res: Response) {
  const shiftId = shiftIdOf(req);
  if (shiftId === null) return bad(res, "Invalid shift ID");
  await run(res, "Failed to load the shift figures", () => getReconciliation(shiftId));
}

export async function updatePayments(req: Request, res: Response) {
  const shiftId = shiftIdOf(req);
  if (shiftId === null) return bad(res, "Invalid shift ID");

  const raw = req.body?.payments;
  if (!Array.isArray(raw) || raw.length === 0) return bad(res, "Enter at least one attendant's payments");

  const list: AttendantPayments[] = [];

  for (const p of raw) {
    const values = {
      cash: p?.cash ?? 0,
      momo: p?.momo ?? 0,
      card: p?.card ?? 0,
      coupon: p?.coupon ?? 0,
      credit: p?.credit ?? 0,
    };

    if (!p || !Number.isInteger(p.attendantId) || !Object.values(values).every(isMoney)) {
      return bad(res, "Amounts must be numbers of zero or more");
    }

    list.push({ attendantId: p.attendantId, ...values });
  }

  if (new Set(list.map((p) => p.attendantId)).size !== list.length) {
    return bad(res, "Each attendant can only be entered once");
  }

  await run(res, "Failed to save the payments", () => savePayments(shiftId, list, req.user!.id));
}

export async function createExpense(req: Request, res: Response) {
  const shiftId = shiftIdOf(req);
  if (shiftId === null) return bad(res, "Invalid shift ID");

  const b = req.body ?? {};
  const description = text(b.description, 255);
  const category = text(b.category, 100);

  if (!description) return bad(res, "Enter what the money was spent on");
  if (!isMoney(b.amount) || b.amount === 0) return bad(res, "Enter an amount above zero");
  if (!EXPENSE_CATEGORIES.includes(category)) return bad(res, "Choose a category");
  if (b.paidFrom !== "OFFICE_CASH" && b.paidFrom !== "ATTENDANT_CASH") {
    return bad(res, "Choose who paid it");
  }

  const attendantId =
    b.paidFrom === "ATTENDANT_CASH" && Number.isInteger(b.attendantId) ? (b.attendantId as number) : null;

  await run(res, "Failed to save the expense", () =>
    addExpense(
      shiftId,
      { description, amount: b.amount, category, paidFrom: b.paidFrom, attendantId, notes: text(b.notes, 2000) },
      req.user!.id
    )
  );
}

export async function deleteExpense(req: Request, res: Response) {
  const shiftId = shiftIdOf(req);
  const expenseId = Number(req.params.expenseId);
  if (shiftId === null || !Number.isInteger(expenseId)) return bad(res, "Invalid ID");
  await run(res, "Failed to remove the expense", () => removeExpense(shiftId, expenseId));
}

export async function close(req: Request, res: Response) {
  const shiftId = shiftIdOf(req);
  if (shiftId === null) return bad(res, "Invalid shift ID");

  if (!isMoney(req.body?.cashCounted)) return bad(res, "Enter the cash counted (0 or more)");

  await run(res, "Failed to close the shift", () =>
    closeShift(shiftId, { cashCounted: req.body.cashCounted, notes: text(req.body.notes, 2000) }, req.user!.id)
  );
}

export async function reopen(req: Request, res: Response) {
  const shiftId = shiftIdOf(req);
  if (shiftId === null) return bad(res, "Invalid shift ID");
  await run(res, "Failed to reopen the shift", () => reopenShift(shiftId));
}

export async function createDeposit(req: Request, res: Response) {
  const shiftId = shiftIdOf(req);
  if (shiftId === null) return bad(res, "Invalid shift ID");

  const b = req.body ?? {};
  const bankName = text(b.bankName, 100);
  const slipNumber = text(b.slipNumber, 100);

  if (!isMoney(b.amount) || b.amount === 0) return bad(res, "Enter the amount deposited");
  if (!isDate(b.depositDate)) return bad(res, "Enter the deposit date");
  if (!bankName) return bad(res, "Enter the bank");
  if (!slipNumber) return bad(res, "Enter the deposit slip number");

  await run(res, "Failed to record the deposit", () =>
    addDeposit(shiftId, { depositDate: b.depositDate, amount: b.amount, bankName, slipNumber }, req.user!.id)
  );
}

export async function deleteDeposit(req: Request, res: Response) {
  const shiftId = shiftIdOf(req);
  const depositId = Number(req.params.depositId);
  if (shiftId === null || !Number.isInteger(depositId)) return bad(res, "Invalid ID");
  await run(res, "Failed to remove the deposit", () => removeDeposit(shiftId, depositId));
}
