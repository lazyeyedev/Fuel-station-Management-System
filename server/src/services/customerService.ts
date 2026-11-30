import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

import pool from "../config/database";
import { HttpError } from "../utils/httpError";

const cents = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export const CUSTOMER_PAYMENT_METHODS = ["CASH", "MOMO", "CARD", "BANK_TRANSFER"] as const;
export type CustomerPaymentMethod = (typeof CUSTOMER_PAYMENT_METHODS)[number];

const BALANCE_SQL = `
  (COALESCE((SELECT SUM(cs.amount) FROM credit_sales cs WHERE cs.customer_id = c.id), 0)
   - COALESCE((SELECT SUM(cp.amount) FROM customer_payments cp WHERE cp.customer_id = c.id), 0))
`;

async function openShift(shiftId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT id, station_id, status FROM shifts WHERE id = ?",
    [shiftId]
  );
  if (rows.length === 0) throw new HttpError("Shift not found", 404);
  if (rows[0].status !== "OPEN") {
    throw new HttpError("That shift is closed. Ask an administrator to reopen it to make changes.", 409);
  }
  return rows[0] as { id: number; station_id: number; status: string };
}

async function balanceOf(customerId: number): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ${BALANCE_SQL} AS balance FROM customers c WHERE c.id = ?`,
    [customerId]
  );
  return cents(Number(rows[0]?.balance ?? 0));
}

/* =========================
   CUSTOMERS
========================= */

function toCustomer(r: RowDataPacket) {
  const limit = Number(r.credit_limit);
  const balance = cents(Number(r.balance));
  return {
    id: Number(r.id),
    code: (r.customer_code as string | null) ?? "",
    name: r.name as string,
    phone: (r.phone as string | null) ?? "",
    creditLimit: limit,
    active: Boolean(r.active),
    balance,
    available: cents(limit - balance),
    overLimit: balance > limit,
    lastActivity: (r.last_activity as string | null) ?? null,
  };
}

export async function listCustomers(stationId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `
      SELECT c.*, ${BALANCE_SQL} AS balance,
        DATE_FORMAT(GREATEST(
          COALESCE((SELECT MAX(cs.created_at) FROM credit_sales cs WHERE cs.customer_id = c.id), '1970-01-01'),
          COALESCE((SELECT MAX(cp.received_at) FROM customer_payments cp WHERE cp.customer_id = c.id), '1970-01-01')
        ), '%Y-%m-%d') AS last_activity
      FROM customers c
      WHERE c.station_id = ?
      ORDER BY c.active DESC, c.name
    `,
    [stationId]
  );

  return rows.map((r) => {
    const c = toCustomer(r);
    return { ...c, lastActivity: c.lastActivity === "1970-01-01" ? null : c.lastActivity };
  });
}

export interface CustomerInput {
  name: string;
  code: string;
  phone: string;
  creditLimit: number;
  active: boolean;
}

function duplicateCode(error: unknown, code: string) {
  if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
    return new HttpError(`Another customer already uses the code ${code}.`, 409);
  }
  return error;
}

export async function createCustomer(stationId: number, input: CustomerInput) {
  try {
    const [result] = await pool.query<ResultSetHeader>(
      `INSERT INTO customers (station_id, customer_code, name, phone, credit_limit, active)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [stationId, input.code || null, input.name, input.phone || null, cents(input.creditLimit)]
    );
    return result.insertId;
  } catch (error) {
    throw duplicateCode(error, input.code);
  }
}

export async function updateCustomer(customerId: number, input: CustomerInput) {
  try {
    const [result] = await pool.query<ResultSetHeader>(
      `UPDATE customers SET customer_code = ?, name = ?, phone = ?, credit_limit = ?, active = ?
        WHERE id = ?`,
      [input.code || null, input.name, input.phone || null, cents(input.creditLimit), input.active ? 1 : 0, customerId]
    );
    if (result.affectedRows === 0) throw new HttpError("Customer not found", 404);
  } catch (error) {
    throw duplicateCode(error, input.code);
  }
}

/** Every credit sale and payment for one customer, oldest first, with a running balance */
export async function getStatement(customerId: number) {
  const [customers] = await pool.query<RowDataPacket[]>(
    `SELECT c.*, ${BALANCE_SQL} AS balance, NULL AS last_activity FROM customers c WHERE c.id = ?`,
    [customerId]
  );
  if (customers.length === 0) throw new HttpError("Customer not found", 404);

  const [sales] = await pool.query<RowDataPacket[]>(
    `SELECT cs.id, DATE_FORMAT(cs.created_at, '%Y-%m-%dT%H:%i') AS at, cs.litres, cs.unit_price, cs.amount,
            cs.vehicle_number, cs.slip_number, ft.name AS fuel_name, a.full_name AS attendant_name,
            cs.shift_id, s.status AS shift_status
       FROM credit_sales cs
       INNER JOIN fuel_types ft ON ft.id = cs.fuel_type_id
       INNER JOIN shifts s ON s.id = cs.shift_id
       LEFT JOIN attendants a ON a.id = cs.attendant_id
      WHERE cs.customer_id = ?`,
    [customerId]
  );

  const [payments] = await pool.query<RowDataPacket[]>(
    `SELECT cp.id, DATE_FORMAT(cp.received_at, '%Y-%m-%dT%H:%i') AS at, cp.amount, cp.payment_method,
            cp.reference, u.full_name AS received_by_name, cp.shift_id, s.status AS shift_status
       FROM customer_payments cp
       LEFT JOIN users u ON u.id = cp.received_by
       LEFT JOIN shifts s ON s.id = cp.shift_id
      WHERE cp.customer_id = ?`,
    [customerId]
  );

  const entries = [
    ...sales.map((s) => ({
      kind: "SALE" as const,
      id: Number(s.id),
      at: s.at as string,
      description:
        `${round3(Number(s.litres))} L ${s.fuel_name} @ ${Number(s.unit_price)}` +
        (s.vehicle_number ? `, vehicle ${s.vehicle_number}` : "") +
        (s.slip_number ? `, slip ${s.slip_number}` : "") +
        (s.attendant_name ? ` (${s.attendant_name})` : ""),
      charge: Number(s.amount),
      payment: 0,
      editable: s.shift_status === "OPEN",
      shiftId: Number(s.shift_id),
    })),
    ...payments.map((p) => ({
      kind: "PAYMENT" as const,
      id: Number(p.id),
      at: p.at as string,
      description:
        `Payment by ${String(p.payment_method).replace("_", " ").toLowerCase()}` +
        (p.reference ? `, ref ${p.reference}` : "") +
        (p.received_by_name ? ` (received by ${p.received_by_name})` : ""),
      charge: 0,
      payment: Number(p.amount),
      editable: p.shift_id === null || p.shift_status === "OPEN",
      shiftId: (p.shift_id as number | null) ?? null,
    })),
  ].sort((a, b) => {
    // Oldest first; within the same minute, sales before payments, then in the order entered
    if (a.at !== b.at) return a.at < b.at ? -1 : 1;
    if (a.kind !== b.kind) return a.kind === "SALE" ? -1 : 1;
    return a.id - b.id;
  });

  let running = 0;
  const withBalance = entries.map((e) => {
    running = cents(running + e.charge - e.payment);
    return { ...e, balance: running };
  });

  return { customer: toCustomer(customers[0]), entries: withBalance };
}

/* =========================
   PAYMENTS FROM CUSTOMERS
========================= */

export async function addCustomerPayment(
  customerId: number,
  input: { amount: number; method: CustomerPaymentMethod; reference: string; shiftId: number | null },
  userId: number
) {
  if (input.method === "CASH" && input.shiftId === null) {
    throw new HttpError("Cash payments go into a shift's cash box. Choose the open shift.");
  }

  if (input.shiftId !== null) await openShift(input.shiftId);

  const balance = await balanceOf(customerId);

  if (cents(input.amount) > balance) {
    throw new HttpError(
      balance <= 0
        ? "This customer does not owe anything."
        : `This customer only owes ${balance.toFixed(2)}. Record the payment for that amount.`
    );
  }

  await pool.query(
    `INSERT INTO customer_payments (customer_id, shift_id, amount, payment_method, reference, received_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [customerId, input.shiftId, cents(input.amount), input.method, input.reference || null, userId]
  );

  return getStatement(customerId);
}

export async function removeCustomerPayment(customerId: number, paymentId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT shift_id FROM customer_payments WHERE id = ? AND customer_id = ?",
    [paymentId, customerId]
  );
  if (rows.length === 0) throw new HttpError("Payment not found", 404);
  if (rows[0].shift_id !== null) await openShift(rows[0].shift_id);

  await pool.query("DELETE FROM customer_payments WHERE id = ?", [paymentId]);
  return getStatement(customerId);
}

/* =========================
   CREDIT SALES (per shift)
========================= */

export async function getShiftCreditSales(shiftId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT cs.id, cs.customer_id, c.name AS customer_name, cs.attendant_id, a.full_name AS attendant_name,
            ft.code AS fuel_code, ft.name AS fuel_name, cs.litres, cs.unit_price, cs.amount,
            cs.vehicle_number, cs.slip_number, u.full_name AS approved_by_name
       FROM credit_sales cs
       INNER JOIN customers c ON c.id = cs.customer_id
       INNER JOIN fuel_types ft ON ft.id = cs.fuel_type_id
       LEFT JOIN attendants a ON a.id = cs.attendant_id
       LEFT JOIN users u ON u.id = cs.approved_by
      WHERE cs.shift_id = ?
      ORDER BY cs.id`,
    [shiftId]
  );

  return rows.map((r) => ({
    id: Number(r.id),
    customerId: Number(r.customer_id),
    customerName: r.customer_name as string,
    attendantId: (r.attendant_id as number | null) ?? null,
    attendantName: (r.attendant_name as string | null) ?? null,
    fuelCode: r.fuel_code as string,
    fuelName: r.fuel_name as string,
    litres: Number(r.litres),
    unitPrice: Number(r.unit_price),
    amount: Number(r.amount),
    vehicleNumber: (r.vehicle_number as string | null) ?? "",
    slipNumber: (r.slip_number as string | null) ?? "",
    overLimitApprovedBy: (r.approved_by_name as string | null) ?? null,
  }));
}

export interface CreditSaleInput {
  customerId: number;
  attendantId: number;
  fuelCode: string;
  litres: number;
  vehicleNumber: string;
  slipNumber: string;
  allowOverLimit: boolean;
}

export async function addCreditSale(shiftId: number, input: CreditSaleInput, user: { id: number; role: string }) {
  const shift = await openShift(shiftId);

  const [assigned] = await pool.query<RowDataPacket[]>(
    "SELECT 1 FROM shift_assignments WHERE shift_id = ? AND attendant_id = ? LIMIT 1",
    [shiftId, input.attendantId]
  );
  if (assigned.length === 0) throw new HttpError("That attendant did not work this shift.");

  const [customers] = await pool.query<RowDataPacket[]>(
    "SELECT id, name, credit_limit, active FROM customers WHERE id = ? AND station_id = ?",
    [input.customerId, shift.station_id]
  );
  if (customers.length === 0 || !customers[0].active) {
    throw new HttpError("That customer does not exist or has been switched off.");
  }

  const [fuels] = await pool.query<RowDataPacket[]>(
    `SELECT ft.id, ft.name, fp.price_per_litre
       FROM fuel_types ft
       LEFT JOIN fuel_prices fp
         ON fp.fuel_type_id = ft.id AND fp.station_id = ? AND fp.effective_to IS NULL
      WHERE ft.code = ? AND ft.active = 1`,
    [shift.station_id, input.fuelCode]
  );
  if (fuels.length === 0) throw new HttpError("That fuel is not sold here.");
  if (fuels[0].price_per_litre === null) throw new HttpError(`There is no price for ${fuels[0].name}. Set it in Settings.`);

  const price = Number(fuels[0].price_per_litre);
  const litres = round3(input.litres);
  const amount = cents(litres * price);

  const customer = customers[0];
  const balance = await balanceOf(input.customerId);
  const limit = Number(customer.credit_limit);
  const canOverride = user.role === "ADMIN" || user.role === "MANAGER";
  const over = cents(balance + amount) > limit;

  if (over && !(input.allowOverLimit && canOverride)) {
    throw new HttpError(
      `${customer.name} owes ${balance.toFixed(2)} with a limit of ${limit.toFixed(2)}. ` +
        `This sale of ${amount.toFixed(2)} would take them over.` +
        (canOverride ? " Confirm to allow it anyway." : " A manager must approve it."),
      409
    );
  }

  await pool.query(
    `INSERT INTO credit_sales
       (customer_id, shift_id, attendant_id, fuel_type_id, litres, unit_price, amount,
        vehicle_number, slip_number, approved_by, recorded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.customerId,
      shiftId,
      input.attendantId,
      fuels[0].id,
      litres,
      price,
      amount,
      input.vehicleNumber || null,
      input.slipNumber || null,
      over ? user.id : null,
      user.id,
    ]
  );

  return getShiftCreditSales(shiftId);
}

export async function removeCreditSale(shiftId: number, saleId: number) {
  await openShift(shiftId);

  const [result] = await pool.query<ResultSetHeader>(
    "DELETE FROM credit_sales WHERE id = ? AND shift_id = ?",
    [saleId, shiftId]
  );
  if (result.affectedRows === 0) throw new HttpError("Credit sale not found", 404);

  return getShiftCreditSales(shiftId);
}
