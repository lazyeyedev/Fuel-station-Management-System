import type { PoolConnection, RowDataPacket } from "mysql2/promise";

import pool from "../config/database";
import { HttpError } from "../utils/httpError";

export const PAYMENT_METHODS = ["CASH", "MOMO", "CARD", "COUPON", "CREDIT"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const EXPENSE_CATEGORIES = [
  "Refreshments",
  "Cleaning",
  "Station Supplies",
  "Repairs",
  "Transport",
  "Utilities",
  "Other",
];

type Db = typeof pool | PoolConnection;

const cents = (n: number) => Math.round(n * 100) / 100;

interface ShiftRow extends RowDataPacket {
  id: number;
  station_id: number;
  shift_date: string;
  shift_type: "MORNING" | "AFTERNOON" | "NIGHT";
  status: "OPEN" | "CLOSED" | "LOCKED";
}

async function getShift(db: Db, shiftId: number, lock = false): Promise<ShiftRow> {
  const [rows] = await db.query<ShiftRow[]>(
    `SELECT id, station_id, DATE_FORMAT(shift_date, '%Y-%m-%d') AS shift_date,
            shift_type, status
       FROM shifts WHERE id = ?${lock ? " FOR UPDATE" : ""}`,
    [shiftId]
  );

  if (rows.length === 0) throw new HttpError("Shift not found", 404);
  return rows[0];
}

function requireOpen(shift: ShiftRow) {
  if (shift.status !== "OPEN") {
    throw new HttpError("This shift is closed. Ask an administrator to reopen it to make changes.", 409);
  }
}

/* =========================
   RECONCILIATION
   One calculation, used both to show the figures and to close the shift.
========================= */

export async function getReconciliation(shiftId: number, db: Db = pool) {
  const shift = await getShift(db, shiftId);

  // Every attendant who worked this shift, even if they have not sold anything yet
  const [people] = await db.query<RowDataPacket[]>(
    `SELECT DISTINCT a.id, a.full_name
       FROM shift_assignments sa INNER JOIN attendants a ON a.id = sa.attendant_id
      WHERE sa.shift_id = ?
      ORDER BY a.full_name`,
    [shiftId]
  );

  const [sales] = await db.query<RowDataPacket[]>(
    `SELECT pr.attendant_id, n.name AS nozzle_name, pr.sales_amount, pr.litres_sold
       FROM pump_readings pr INNER JOIN nozzles n ON n.id = pr.nozzle_id
      WHERE pr.shift_id = ?
      ORDER BY n.name`,
    [shiftId]
  );

  const [payments] = await db.query<RowDataPacket[]>(
    `SELECT attendant_id, payment_method, SUM(amount) AS amount
       FROM payments
      WHERE shift_id = ? AND attendant_id IS NOT NULL AND payment_method <> 'CREDIT'
      GROUP BY attendant_id, payment_method`,
    [shiftId]
  );

  const [expenses] = await db.query<RowDataPacket[]>(
    `SELECT e.id, e.description, e.amount, e.paid_from, e.category, e.notes,
            e.attendant_id, a.full_name AS attendant_name,
            u.full_name AS approved_by_name,
            DATE_FORMAT(e.created_at, '%Y-%m-%dT%H:%i:%s') AS created_at
       FROM expenses e
       LEFT JOIN attendants a ON a.id = e.attendant_id
       LEFT JOIN users u ON u.id = e.approved_by
      WHERE e.shift_id = ?
      ORDER BY e.id`,
    [shiftId]
  );

  const [credit] = await db.query<RowDataPacket[]>(
    `SELECT attendant_id, SUM(amount) AS amount
       FROM credit_sales WHERE shift_id = ? AND attendant_id IS NOT NULL
      GROUP BY attendant_id`,
    [shiftId]
  );

  const [customerPaid] = await db.query<RowDataPacket[]>(
    `SELECT payment_method, SUM(amount) AS amount
       FROM customer_payments WHERE shift_id = ?
      GROUP BY payment_method`,
    [shiftId]
  );

  const [counts] = await db.query<RowDataPacket[]>(
    `SELECT
       (SELECT COUNT(*) FROM shift_assignments WHERE shift_id = ?) AS assigned,
       (SELECT COUNT(*) FROM pump_readings WHERE shift_id = ?) AS entered`,
    [shiftId, shiftId]
  );

  const [closings] = await db.query<RowDataPacket[]>(
    `SELECT sc.*, u.full_name AS closed_by_name,
            DATE_FORMAT(sc.closed_at, '%Y-%m-%dT%H:%i:%s') AS closed_at_text
       FROM shift_closings sc LEFT JOIN users u ON u.id = sc.closed_by
      WHERE sc.shift_id = ?`,
    [shiftId]
  );

  const [deposits] = await db.query<RowDataPacket[]>(
    `SELECT d.id, DATE_FORMAT(d.deposit_date, '%Y-%m-%d') AS deposit_date,
            d.amount, d.bank_name, d.slip_number, u.full_name AS recorded_by_name
       FROM bank_deposits d LEFT JOIN users u ON u.id = d.recorded_by
      WHERE d.shift_id = ?
      ORDER BY d.deposit_date, d.id`,
    [shiftId]
  );

  const attendants = people.map((p) => {
    const id = p.id as number;
    const mine = sales.filter((s) => s.attendant_id === id);
    const expected = cents(mine.reduce((sum, s) => sum + Number(s.sales_amount), 0));

    const paid: Record<PaymentMethod, number> = { CASH: 0, MOMO: 0, CARD: 0, COUPON: 0, CREDIT: 0 };
    payments
      .filter((r) => r.attendant_id === id)
      .forEach((r) => {
        paid[r.payment_method as PaymentMethod] = cents(Number(r.amount));
      });

    // Credit is what was recorded as credit sales for this attendant, not typed in
    paid.CREDIT = cents(Number(credit.find((r) => r.attendant_id === id)?.amount ?? 0));

    const attendantExpenses = cents(
      expenses
        .filter((e) => e.paid_from === "ATTENDANT_CASH" && e.attendant_id === id)
        .reduce((sum, e) => sum + Number(e.amount), 0)
    );

    const handedIn = cents(PAYMENT_METHODS.reduce((sum, m) => sum + paid[m], 0));
    const accounted = cents(handedIn + attendantExpenses);

    return {
      attendantId: id,
      name: p.full_name as string,
      nozzles: mine.map((s) => ({
        name: s.nozzle_name as string,
        litres: Number(s.litres_sold),
        amount: Number(s.sales_amount),
      })),
      expected,
      payments: {
        cash: paid.CASH,
        momo: paid.MOMO,
        card: paid.CARD,
        coupon: paid.COUPON,
        credit: paid.CREDIT,
      },
      paymentsEntered: payments.some((r) => r.attendant_id === id),
      handedIn,
      attendantExpenses,
      accounted,
      // Negative = short, positive = over
      variance: cents(accounted - expected),
    };
  });

  const sum = (pick: (a: (typeof attendants)[number]) => number) =>
    cents(attendants.reduce((total, a) => total + pick(a), 0));

  const officeExpenses = cents(
    expenses
      .filter((e) => e.paid_from === "OFFICE_CASH")
      .reduce((total, e) => total + Number(e.amount), 0)
  );

  const cash = sum((a) => a.payments.cash);

  const customerCash = cents(Number(customerPaid.find((r) => r.payment_method === "CASH")?.amount ?? 0));
  const customerOther = cents(
    customerPaid.filter((r) => r.payment_method !== "CASH").reduce((t, r) => t + Number(r.amount), 0)
  );

  const totals = {
    expected: sum((a) => a.expected),
    cash,
    momo: sum((a) => a.payments.momo),
    card: sum((a) => a.payments.card),
    coupon: sum((a) => a.payments.coupon),
    credit: sum((a) => a.payments.credit),
    attendantExpenses: sum((a) => a.attendantExpenses),
    officeExpenses,
    accounted: sum((a) => a.accounted),
    variance: sum((a) => a.variance),
    // Customers paying off their accounts during the shift
    customerCash,
    customerOther,
    // What should be in the cash box: cash from attendants and account customers,
    // less what the office paid out of it
    expectedCash: cents(cash + customerCash - officeExpenses),
  };

  const c = closings[0];

  return {
    shift: {
      id: shift.id,
      shiftDate: shift.shift_date,
      shiftType: shift.shift_type,
      status: shift.status,
    },
    readings: {
      assigned: Number(counts[0].assigned),
      entered: Number(counts[0].entered),
    },
    attendants,
    totals,
    expenses: expenses.map((e) => ({
      id: Number(e.id),
      description: e.description as string,
      amount: Number(e.amount),
      paidFrom: e.paid_from as "OFFICE_CASH" | "ATTENDANT_CASH",
      attendantId: (e.attendant_id as number | null) ?? null,
      attendantName: (e.attendant_name as string | null) ?? null,
      category: (e.category as string | null) ?? "",
      notes: (e.notes as string | null) ?? "",
      approvedBy: (e.approved_by_name as string | null) ?? null,
      createdAt: e.created_at as string,
    })),
    closing: c
      ? {
          closedAt: c.closed_at_text as string,
          closedBy: (c.closed_by_name as string | null) ?? null,
          expectedSales: Number(c.expected_sales),
          variance: Number(c.variance),
          expectedCash: cents(Number(c.cash_submitted) + Number(c.customer_cash) - Number(c.office_expenses)),
          cashCounted: Number(c.actual_cash),
          cashDifference: Number(c.cash_difference),
          notes: (c.notes as string | null) ?? "",
        }
      : null,
    deposits: deposits.map((d) => ({
      id: Number(d.id),
      depositDate: d.deposit_date as string,
      amount: Number(d.amount),
      bankName: d.bank_name as string,
      slipNumber: d.slip_number as string,
      recordedBy: (d.recorded_by_name as string | null) ?? null,
    })),
  };
}

async function attendantIdsOf(db: Db, shiftId: number): Promise<Set<number>> {
  const [rows] = await db.query<RowDataPacket[]>(
    "SELECT DISTINCT attendant_id FROM shift_assignments WHERE shift_id = ?",
    [shiftId]
  );
  return new Set(rows.map((r) => r.attendant_id as number));
}

/* =========================
   PAYMENTS
========================= */

export interface AttendantPayments {
  attendantId: number;
  cash: number;
  momo: number;
  card: number;
  coupon: number;
  credit: number;
}

/** Replaces what each listed attendant handed in for this shift. */
export async function savePayments(shiftId: number, list: AttendantPayments[], userId: number) {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const shift = await getShift(conn, shiftId, true);
    requireOpen(shift);

    const allowed = await attendantIdsOf(conn, shiftId);

    for (const p of list) {
      if (!allowed.has(p.attendantId)) {
        throw new HttpError("One of the attendants did not work this shift.");
      }

      await conn.query("DELETE FROM payments WHERE shift_id = ? AND attendant_id = ? AND sale_id IS NULL", [
        shiftId,
        p.attendantId,
      ]);

      const rows: [PaymentMethod, number][] = [
        ["CASH", p.cash],
        ["MOMO", p.momo],
        ["CARD", p.card],
        ["COUPON", p.coupon],
      ];

      // A zero cash row is kept so "entered as zero" differs from "not entered"
      for (const [method, amount] of rows) {
        if (amount > 0 || method === "CASH") {
          await conn.query(
            `INSERT INTO payments (station_id, shift_id, attendant_id, payment_method, amount, recorded_by)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [shift.station_id, shiftId, p.attendantId, method, cents(amount), userId]
          );
        }
      }
    }

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  return getReconciliation(shiftId);
}

/* =========================
   EXPENSES
========================= */

export interface ExpenseInput {
  description: string;
  amount: number;
  category: string;
  paidFrom: "OFFICE_CASH" | "ATTENDANT_CASH";
  attendantId: number | null;
  notes: string;
}

export async function addExpense(shiftId: number, input: ExpenseInput, userId: number) {
  const shift = await getShift(pool, shiftId);
  requireOpen(shift);

  if (input.paidFrom === "ATTENDANT_CASH") {
    const allowed = await attendantIdsOf(pool, shiftId);
    if (input.attendantId === null || !allowed.has(input.attendantId)) {
      throw new HttpError("Choose the attendant who paid it. They must be working this shift.");
    }
  }

  await pool.query(
    `INSERT INTO expenses
       (station_id, shift_id, attendant_id, description, amount, paid_from, category, approved_by, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      shift.station_id,
      shiftId,
      input.paidFrom === "ATTENDANT_CASH" ? input.attendantId : null,
      input.description,
      cents(input.amount),
      input.paidFrom,
      input.category,
      userId,
      input.notes || null,
    ]
  );

  return getReconciliation(shiftId);
}

export async function removeExpense(shiftId: number, expenseId: number) {
  const shift = await getShift(pool, shiftId);
  requireOpen(shift);

  const [result] = await pool.query<import("mysql2").ResultSetHeader>(
    "DELETE FROM expenses WHERE id = ? AND shift_id = ?",
    [expenseId, shiftId]
  );

  if (result.affectedRows === 0) throw new HttpError("Expense not found", 404);

  return getReconciliation(shiftId);
}

/* =========================
   CLOSE / REOPEN
========================= */

export async function closeShift(
  shiftId: number,
  input: { cashCounted: number; notes: string },
  userId: number
) {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const shift = await getShift(conn, shiftId, true);
    requireOpen(shift);

    const rec = await getReconciliation(shiftId, conn);

    if (rec.readings.entered < rec.readings.assigned) {
      const missing = rec.readings.assigned - rec.readings.entered;
      throw new HttpError(
        `${missing} nozzle${missing === 1 ? " has" : "s have"} no closing reading. Finish Daily Entry first.`,
        409
      );
    }

    const notEntered = rec.attendants.filter((a) => !a.paymentsEntered);
    if (notEntered.length > 0) {
      throw new HttpError(
        `Enter what ${notEntered.map((a) => a.name).join(", ")} handed in on Payment Summary first. Enter 0 if nothing.`,
        409
      );
    }

    const t = rec.totals;

    await conn.query(
      `INSERT INTO shift_closings
         (shift_id, expected_sales, cash_submitted, customer_cash, actual_cash, total_momo, total_card,
          total_coupon, total_credit, total_expenses, attendant_expenses, office_expenses,
          variance, cash_difference, closed_by, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        shiftId,
        t.expected,
        t.cash,
        t.customerCash,
        cents(input.cashCounted),
        t.momo,
        t.card,
        t.coupon,
        t.credit,
        cents(t.attendantExpenses + t.officeExpenses),
        t.attendantExpenses,
        t.officeExpenses,
        t.variance,
        cents(input.cashCounted - t.expectedCash),
        userId,
        input.notes || null,
      ]
    );

    await conn.query("UPDATE shifts SET status = 'CLOSED', closed_at = NOW() WHERE id = ?", [shiftId]);

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  return getReconciliation(shiftId);
}

export async function reopenShift(shiftId: number) {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const shift = await getShift(conn, shiftId, true);

    if (shift.status !== "CLOSED") {
      throw new HttpError("Only a closed shift can be reopened.", 409);
    }

    await conn.query("DELETE FROM shift_closings WHERE shift_id = ?", [shiftId]);
    await conn.query("UPDATE shifts SET status = 'OPEN', closed_at = NULL WHERE id = ?", [shiftId]);

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  return getReconciliation(shiftId);
}

/* =========================
   BANK DEPOSITS
========================= */

export async function addDeposit(
  shiftId: number,
  input: { depositDate: string; amount: number; bankName: string; slipNumber: string },
  userId: number
) {
  const shift = await getShift(pool, shiftId);

  try {
    await pool.query(
      `INSERT INTO bank_deposits
         (station_id, shift_id, deposit_date, amount, bank_name, slip_number, recorded_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [shift.station_id, shiftId, input.depositDate, cents(input.amount), input.bankName, input.slipNumber, userId]
    );
  } catch (error) {
    if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
      throw new HttpError(`Slip ${input.slipNumber} at ${input.bankName} has already been recorded.`, 409);
    }
    throw error;
  }

  return getReconciliation(shiftId);
}

export async function removeDeposit(shiftId: number, depositId: number) {
  const [result] = await pool.query<import("mysql2").ResultSetHeader>(
    "DELETE FROM bank_deposits WHERE id = ? AND shift_id = ?",
    [depositId, shiftId]
  );

  if (result.affectedRows === 0) throw new HttpError("Deposit not found", 404);

  return getReconciliation(shiftId);
}
