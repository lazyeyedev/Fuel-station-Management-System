import type { Request, Response } from "express";

import {
  CUSTOMER_PAYMENT_METHODS,
  addCreditSale,
  addCustomerPayment,
  createCustomer,
  getShiftCreditSales,
  getStatement,
  listCustomers,
  removeCreditSale,
  removeCustomerPayment,
  updateCustomer,
  type CustomerInput,
  type CustomerPaymentMethod,
} from "../services/customerService";
import { HttpError } from "../utils/httpError";

const MAX = 10_000_000_000;
const isAmount = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v < MAX;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const idOf = (v: unknown) => (Number.isInteger(Number(v)) && v !== "" && v !== undefined ? Number(v) : null);

function bad(res: Response, message: string) {
  return res.status(400).json({ success: false, message });
}

async function run(res: Response, fallback: string, work: () => Promise<unknown>, status = 200) {
  try {
    res.status(status).json({ success: true, data: await work() });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error(fallback, error);
    res.status(500).json({ success: false, message: fallback });
  }
}

function customerInput(body: Record<string, unknown>): CustomerInput | string {
  const name = text(body.name, 150);
  if (!name) return "Enter the customer's name";
  if (!isAmount(body.creditLimit) || body.creditLimit === 0) return "Enter a credit limit above zero";

  const code = text(body.code, 50).toUpperCase();
  if (code && !/^[A-Z0-9_-]+$/.test(code)) return "The code can only use letters, numbers, - and _";

  return {
    name,
    code,
    phone: text(body.phone, 50),
    creditLimit: body.creditLimit,
    active: body.active === undefined ? true : Boolean(body.active),
  };
}

/* ----- customers ----- */

export async function list(req: Request, res: Response) {
  const stationId = idOf(req.query.stationId);
  if (stationId === null) return bad(res, "stationId is required");
  await run(res, "Failed to load customers", () => listCustomers(stationId));
}

export async function create(req: Request, res: Response) {
  const stationId = idOf(req.body?.stationId);
  if (stationId === null) return bad(res, "stationId is required");

  const input = customerInput(req.body ?? {});
  if (typeof input === "string") return bad(res, input);

  await run(res, "Failed to add the customer", async () => getStatement(await createCustomer(stationId, input)), 201);
}

export async function update(req: Request, res: Response) {
  const id = idOf(req.params.id);
  if (id === null) return bad(res, "Invalid customer");

  const input = customerInput(req.body ?? {});
  if (typeof input === "string") return bad(res, input);

  await run(res, "Failed to update the customer", async () => {
    await updateCustomer(id, input);
    return getStatement(id);
  });
}

export async function statement(req: Request, res: Response) {
  const id = idOf(req.params.id);
  if (id === null) return bad(res, "Invalid customer");
  await run(res, "Failed to load the statement", () => getStatement(id));
}

/* ----- payments from customers ----- */

export async function receivePayment(req: Request, res: Response) {
  const id = idOf(req.params.id);
  if (id === null) return bad(res, "Invalid customer");

  const b = req.body ?? {};
  if (!isAmount(b.amount) || b.amount === 0) return bad(res, "Enter the amount paid");
  if (!CUSTOMER_PAYMENT_METHODS.includes(b.method)) return bad(res, "Choose how they paid");

  const shiftId = b.shiftId === null || b.shiftId === undefined ? null : idOf(b.shiftId);

  await run(res, "Failed to record the payment", () =>
    addCustomerPayment(
      id,
      { amount: b.amount, method: b.method as CustomerPaymentMethod, reference: text(b.reference, 150), shiftId },
      req.user!.id
    )
  );
}

export async function deletePayment(req: Request, res: Response) {
  const id = idOf(req.params.id);
  const paymentId = idOf(req.params.paymentId);
  if (id === null || paymentId === null) return bad(res, "Invalid ID");
  await run(res, "Failed to remove the payment", () => removeCustomerPayment(id, paymentId));
}

/* ----- credit sales (per shift) ----- */

export async function listCreditSales(req: Request, res: Response) {
  const shiftId = idOf(req.params.id);
  if (shiftId === null) return bad(res, "Invalid shift ID");
  await run(res, "Failed to load credit sales", () => getShiftCreditSales(shiftId));
}

export async function createCreditSale(req: Request, res: Response) {
  const shiftId = idOf(req.params.id);
  if (shiftId === null) return bad(res, "Invalid shift ID");

  const b = req.body ?? {};
  if (!Number.isInteger(b.customerId)) return bad(res, "Choose the customer");
  if (!Number.isInteger(b.attendantId)) return bad(res, "Choose the attendant who served them");
  if (typeof b.fuelCode !== "string" || !b.fuelCode) return bad(res, "Choose the fuel");
  if (!isAmount(b.litres) || b.litres === 0) return bad(res, "Enter the litres");

  await run(res, "Failed to record the credit sale", () =>
    addCreditSale(
      shiftId,
      {
        customerId: b.customerId,
        attendantId: b.attendantId,
        fuelCode: b.fuelCode,
        litres: b.litres,
        vehicleNumber: text(b.vehicleNumber, 50),
        slipNumber: text(b.slipNumber, 100),
        allowOverLimit: b.allowOverLimit === true,
      },
      req.user!
    )
  );
}

export async function deleteCreditSale(req: Request, res: Response) {
  const shiftId = idOf(req.params.id);
  const saleId = idOf(req.params.saleId);
  if (shiftId === null || saleId === null) return bad(res, "Invalid ID");
  await run(res, "Failed to remove the credit sale", () => removeCreditSale(shiftId, saleId));
}
