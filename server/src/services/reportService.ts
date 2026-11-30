import type { RowDataPacket } from "mysql2/promise";

import pool from "../config/database";
import { HttpError } from "../utils/httpError";
import { getShiftReadings } from "./readingService";
import { getReconciliation } from "./settlementService";
import { getDeliveries, getShiftTanks } from "./tankService";
import { getShiftCreditSales } from "./customerService";

/* =========================
   COMMON REPORT FORMAT
   Every report is a list of sections. The page draws them and the Excel
   export writes one sheet per section, so a new report needs no new UI.
========================= */

export type ColumnType = "text" | "money" | "litres" | "number" | "date" | "percent";

export interface Column {
  key: string;
  label: string;
  type: ColumnType;
}

type Cell = string | number | null;

export interface TableSection {
  kind: "table";
  title: string;
  note?: string;
  columns: Column[];
  rows: Record<string, Cell>[];
  totals?: Record<string, Cell>;
}

export interface PairsSection {
  kind: "pairs";
  title: string;
  items: { label: string; value: Cell; type: ColumnType }[];
}

export type Section = TableSection | PairsSection;

export interface Report {
  title: string;
  subtitle: string;
  sections: Section[];
}

const cents = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const SHIFT_ORDER = "FIELD(s.shift_type, 'MORNING', 'AFTERNOON', 'NIGHT')";
const shiftName = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();

const col = (key: string, label: string, type: ColumnType = "text"): Column => ({ key, label, type });

/** Adds up the given columns of a table */
function sumOf(rows: Record<string, Cell>[], keys: string[], label: Record<string, Cell>): Record<string, Cell> {
  const totals: Record<string, Cell> = { ...label };
  for (const k of keys) {
    totals[k] = round3(rows.reduce((t, r) => t + Number(r[k] ?? 0), 0));
  }
  return totals;
}

export interface Range {
  stationId: number;
  from: string;
  to: string;
}

const period = (r: Range) => (r.from === r.to ? r.from : `${r.from} to ${r.to}`);

/* =========================
   SALES
========================= */

async function salesReport(r: Range): Promise<Report> {
  const params = [r.stationId, r.from, r.to];
  const inRange = "s.station_id = ? AND s.shift_date BETWEEN ? AND ?";

  const [byDay] = await pool.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS day, ft.name AS fuel,
            SUM(pr.litres_sold) AS litres, SUM(pr.sales_amount) AS amount
       FROM pump_readings pr
       INNER JOIN shifts s ON s.id = pr.shift_id
       INNER JOIN nozzles n ON n.id = pr.nozzle_id
       INNER JOIN fuel_types ft ON ft.id = n.fuel_type_id
      WHERE ${inRange}
      GROUP BY s.shift_date, ft.id, ft.name
      ORDER BY s.shift_date, ft.id`,
    params
  );

  const [byPrice] = await pool.query<RowDataPacket[]>(
    `SELECT ft.name AS fuel, pr.unit_price AS price,
            SUM(pr.litres_sold) AS litres, SUM(pr.sales_amount) AS amount
       FROM pump_readings pr
       INNER JOIN shifts s ON s.id = pr.shift_id
       INNER JOIN nozzles n ON n.id = pr.nozzle_id
       INNER JOIN fuel_types ft ON ft.id = n.fuel_type_id
      WHERE ${inRange}
      GROUP BY ft.id, ft.name, pr.unit_price
      ORDER BY ft.id, pr.unit_price`,
    params
  );

  const [byNozzle] = await pool.query<RowDataPacket[]>(
    `SELECT p.name AS pump, n.name AS nozzle, ft.name AS fuel,
            SUM(pr.litres_sold) AS litres, SUM(pr.test_litres) AS tests, SUM(pr.sales_amount) AS amount
       FROM pump_readings pr
       INNER JOIN shifts s ON s.id = pr.shift_id
       INNER JOIN nozzles n ON n.id = pr.nozzle_id
       INNER JOIN pumps p ON p.id = n.pump_id
       INNER JOIN fuel_types ft ON ft.id = n.fuel_type_id
      WHERE ${inRange}
      GROUP BY p.id, p.name, p.pump_number, n.id, n.name, n.nozzle_number, ft.name
      ORDER BY p.pump_number, n.nozzle_number`,
    params
  );

  const [paid] = await pool.query<RowDataPacket[]>(
    `SELECT pay.payment_method AS method, SUM(pay.amount) AS amount
       FROM payments pay INNER JOIN shifts s ON s.id = pay.shift_id
      WHERE ${inRange} AND pay.payment_method <> 'CREDIT'
      GROUP BY pay.payment_method`,
    params
  );

  const [credit] = await pool.query<RowDataPacket[]>(
    `SELECT COALESCE(SUM(cs.amount), 0) AS amount
       FROM credit_sales cs INNER JOIN shifts s ON s.id = cs.shift_id
      WHERE ${inRange}`,
    params
  );

  const dayRows = byDay.map((x) => ({
    day: x.day as string,
    fuel: x.fuel as string,
    litres: round3(Number(x.litres)),
    amount: cents(Number(x.amount)),
  }));

  const priceRows = byPrice.map((x) => ({
    fuel: x.fuel as string,
    price: Number(x.price),
    litres: round3(Number(x.litres)),
    amount: cents(Number(x.amount)),
  }));

  const nozzleRows = byNozzle.map((x) => ({
    pump: x.pump as string,
    nozzle: x.nozzle as string,
    fuel: x.fuel as string,
    litres: round3(Number(x.litres)),
    tests: round3(Number(x.tests)),
    amount: cents(Number(x.amount)),
  }));

  const methodLabel: Record<string, string> = { CASH: "Cash", MOMO: "Mobile money", CARD: "Card", COUPON: "Coupons" };
  const mixRows = ["CASH", "MOMO", "CARD", "COUPON"].map((m) => ({
    method: methodLabel[m],
    amount: cents(Number(paid.find((p) => p.method === m)?.amount ?? 0)),
  }));
  mixRows.push({ method: "Credit (account customers)", amount: cents(Number(credit[0].amount)) });

  return {
    title: "Sales report",
    subtitle: period(r),
    sections: [
      {
        kind: "table",
        title: "Sales by day and fuel",
        columns: [col("day", "Date", "date"), col("fuel", "Fuel"), col("litres", "Litres", "litres"), col("amount", "Amount", "money")],
        rows: dayRows,
        totals: sumOf(dayRows, ["litres", "amount"], { day: "Total" }),
      },
      {
        kind: "table",
        title: "Sales by price",
        note: "Each saved reading keeps the price it was sold at, so a price change shows as a separate line.",
        columns: [col("fuel", "Fuel"), col("price", "Price per litre", "money"), col("litres", "Litres", "litres"), col("amount", "Amount", "money")],
        rows: priceRows,
        totals: sumOf(priceRows, ["litres", "amount"], { fuel: "Total" }),
      },
      {
        kind: "table",
        title: "Sales by nozzle",
        columns: [
          col("pump", "Pump"),
          col("nozzle", "Nozzle"),
          col("fuel", "Fuel"),
          col("litres", "Litres sold", "litres"),
          col("tests", "Pump test litres", "litres"),
          col("amount", "Amount", "money"),
        ],
        rows: nozzleRows,
        totals: sumOf(nozzleRows, ["litres", "tests", "amount"], { pump: "Total" }),
      },
      {
        kind: "table",
        title: "How it was paid",
        note: "What attendants handed in, plus credit sales. Shifts without a Payment Summary are not included.",
        columns: [col("method", "Payment type"), col("amount", "Amount", "money")],
        rows: mixRows,
        totals: sumOf(mixRows, ["amount"], { method: "Total" }),
      },
    ],
  };
}

/* =========================
   ATTENDANTS
========================= */

async function attendantsReport(r: Range): Promise<Report> {
  const params = [r.stationId, r.from, r.to];
  const inRange = "s.station_id = ? AND s.shift_date BETWEEN ? AND ?";

  const [worked] = await pool.query<RowDataPacket[]>(
    `SELECT DISTINCT sa.shift_id, sa.attendant_id, a.full_name AS name,
            DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS day, s.shift_type, s.status
       FROM shift_assignments sa
       INNER JOIN shifts s ON s.id = sa.shift_id
       INNER JOIN attendants a ON a.id = sa.attendant_id
      WHERE ${inRange}
      ORDER BY s.shift_date, ${SHIFT_ORDER}, a.full_name`,
    params
  );

  const grouped = async (sql: string) => {
    const [rows] = await pool.query<RowDataPacket[]>(sql, params);
    return rows;
  };

  const sales = await grouped(
    `SELECT pr.shift_id, pr.attendant_id, SUM(pr.sales_amount) AS amount, SUM(pr.litres_sold) AS litres
       FROM pump_readings pr INNER JOIN shifts s ON s.id = pr.shift_id
      WHERE ${inRange} GROUP BY pr.shift_id, pr.attendant_id`
  );
  const pays = await grouped(
    `SELECT pay.shift_id, pay.attendant_id, pay.payment_method, SUM(pay.amount) AS amount
       FROM payments pay INNER JOIN shifts s ON s.id = pay.shift_id
      WHERE ${inRange} AND pay.attendant_id IS NOT NULL AND pay.payment_method <> 'CREDIT'
      GROUP BY pay.shift_id, pay.attendant_id, pay.payment_method`
  );
  const credit = await grouped(
    `SELECT cs.shift_id, cs.attendant_id, SUM(cs.amount) AS amount
       FROM credit_sales cs INNER JOIN shifts s ON s.id = cs.shift_id
      WHERE ${inRange} GROUP BY cs.shift_id, cs.attendant_id`
  );
  const paidOut = await grouped(
    `SELECT e.shift_id, e.attendant_id, SUM(e.amount) AS amount
       FROM expenses e INNER JOIN shifts s ON s.id = e.shift_id
      WHERE ${inRange} AND e.paid_from = 'ATTENDANT_CASH' GROUP BY e.shift_id, e.attendant_id`
  );

  const pick = (rows: RowDataPacket[], shiftId: number, attId: number, field = "amount", method?: string) =>
    Number(
      rows.find((x) => x.shift_id === shiftId && x.attendant_id === attId && (!method || x.payment_method === method))?.[field] ?? 0
    );

  const perShift = worked.map((w) => {
    const sid = w.shift_id as number;
    const aid = w.attendant_id as number;
    const entered = pays.some((p) => p.shift_id === sid && p.attendant_id === aid);
    const expected = cents(pick(sales, sid, aid));
    const cash = pick(pays, sid, aid, "amount", "CASH");
    const momo = pick(pays, sid, aid, "amount", "MOMO");
    const card = pick(pays, sid, aid, "amount", "CARD");
    const coupon = pick(pays, sid, aid, "amount", "COUPON");
    const cr = pick(credit, sid, aid);
    const out = pick(paidOut, sid, aid);
    const accounted = cents(cash + momo + card + coupon + cr + out);

    return {
      attendantId: aid,
      name: w.name as string,
      day: w.day as string,
      shift: shiftName(w.shift_type as string),
      status: w.status as string,
      litres: round3(pick(sales, sid, aid, "litres")),
      expected,
      cash,
      momo,
      card,
      coupon,
      credit: cr,
      paidOut: out,
      accounted,
      entered,
      variance: entered ? cents(accounted - expected) : null,
    };
  });

  const names = [...new Map(perShift.map((p) => [p.attendantId, p.name])).entries()].sort((a, b) =>
    a[1].localeCompare(b[1])
  );

  const summaryRows = names.map(([id, name]) => {
    const mine = perShift.filter((p) => p.attendantId === id);
    const settled = mine.filter((p) => p.entered);
    const total = (k: "litres" | "expected" | "accounted") => round3(mine.reduce((t, p) => t + p[k], 0));
    return {
      name,
      shifts: mine.length,
      litres: total("litres"),
      expected: cents(total("expected")),
      accounted: cents(settled.reduce((t, p) => t + p.accounted, 0)),
      variance: cents(settled.reduce((t, p) => t + (p.variance ?? 0), 0)),
      shortShifts: settled.filter((p) => (p.variance ?? 0) < -0.004).length,
      notEntered: mine.length - settled.length,
    };
  });

  const detailRows = perShift
    .filter((p) => p.entered && Math.abs(p.variance ?? 0) >= 0.005)
    .map((p) => ({
      day: p.day,
      shift: p.shift,
      name: p.name,
      expected: p.expected,
      accounted: p.accounted,
      variance: p.variance,
    }));

  return {
    title: "Attendant report",
    subtitle: period(r),
    sections: [
      {
        kind: "table",
        title: "Summary by attendant",
        note: "Short (-) or over (+) only counts shifts where the Payment Summary was entered.",
        columns: [
          col("name", "Attendant"),
          col("shifts", "Shifts", "number"),
          col("litres", "Litres sold", "litres"),
          col("expected", "Should have collected", "money"),
          col("accounted", "Accounted for", "money"),
          col("variance", "Short / over", "money"),
          col("shortShifts", "Shifts short", "number"),
          col("notEntered", "Shifts not entered", "number"),
        ],
        rows: summaryRows,
        totals: sumOf(summaryRows, ["shifts", "litres", "expected", "accounted", "variance", "shortShifts", "notEntered"], { name: "Total" }),
      },
      {
        kind: "table",
        title: "Every shortage and excess",
        columns: [
          col("day", "Date", "date"),
          col("shift", "Shift"),
          col("name", "Attendant"),
          col("expected", "Should have collected", "money"),
          col("accounted", "Accounted for", "money"),
          col("variance", "Short / over", "money"),
        ],
        rows: detailRows,
        totals: sumOf(detailRows, ["expected", "accounted", "variance"], { day: "Total" }),
      },
    ],
  };
}

/* =========================
   STOCK (WET STOCK)
========================= */

async function stockReport(r: Range): Promise<Report> {
  const [dips] = await pool.query<RowDataPacket[]>(
    `SELECT tr.tank_id, tr.shift_id, tr.opening_litres, tr.dip_litres, t.name AS tank, ft.name AS fuel,
            DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS day, s.shift_type
       FROM tank_readings tr
       INNER JOIN shifts s ON s.id = tr.shift_id
       INNER JOIN tanks t ON t.id = tr.tank_id
       INNER JOIN fuel_types ft ON ft.id = t.fuel_type_id
      WHERE s.station_id = ? AND s.shift_date BETWEEN ? AND ?
      ORDER BY t.tank_number, s.shift_date, ${SHIFT_ORDER}`,
    [r.stationId, r.from, r.to]
  );

  const shiftIds = [...new Set(dips.map((d) => d.shift_id as number))];

  const [received] = shiftIds.length
    ? await pool.query<RowDataPacket[]>(
        `SELECT fr.shift_id, fri.tank_id, SUM(fri.litres) AS litres
           FROM fuel_receipt_items fri INNER JOIN fuel_receipts fr ON fr.id = fri.receipt_id
          WHERE fr.shift_id IN (?) GROUP BY fr.shift_id, fri.tank_id`,
        [shiftIds]
      )
    : [[] as RowDataPacket[]];

  const [sold] = shiftIds.length
    ? await pool.query<RowDataPacket[]>(
        `SELECT pr.shift_id, n.tank_id, SUM(pr.litres_sold) AS litres
           FROM pump_readings pr INNER JOIN nozzles n ON n.id = pr.nozzle_id
          WHERE pr.shift_id IN (?) AND n.tank_id IS NOT NULL GROUP BY pr.shift_id, n.tank_id`,
        [shiftIds]
      )
    : [[] as RowDataPacket[]];

  const find = (rows: RowDataPacket[], sid: number, tid: number) =>
    Number(rows.find((x) => x.shift_id === sid && x.tank_id === tid)?.litres ?? 0);

  const rows = dips.map((d) => {
    const opening = Number(d.opening_litres);
    const rec = find(received, d.shift_id, d.tank_id);
    const out = find(sold, d.shift_id, d.tank_id);
    const expected = round3(opening + rec - out);
    const dip = Number(d.dip_litres);
    return {
      tankId: d.tank_id as number,
      tank: d.tank as string,
      fuel: d.fuel as string,
      day: d.day as string,
      shift: shiftName(d.shift_type as string),
      opening,
      received: round3(rec),
      sold: round3(out),
      expected,
      dip,
      variance: round3(dip - expected),
    };
  });

  const tanks = [...new Map(rows.map((x) => [x.tankId, x])).values()];
  const summary = tanks.map((t) => {
    const mine = rows.filter((x) => x.tankId === t.tankId);
    const soldTotal = round3(mine.reduce((s, x) => s + x.sold, 0));
    const variance = round3(mine.reduce((s, x) => s + x.variance, 0));
    return {
      tank: t.tank,
      fuel: t.fuel,
      dips: mine.length,
      received: round3(mine.reduce((s, x) => s + x.received, 0)),
      sold: soldTotal,
      variance,
      // Losses are judged against throughput; 0.5% of sales is a common alarm level
      pct: soldTotal > 0 ? Math.round((variance / soldTotal) * 10000) / 100 : null,
    };
  });

  return {
    title: "Stock report",
    subtitle: period(r),
    sections: [
      {
        kind: "table",
        title: "Gain or loss by tank",
        note: "Only shifts where the tank was dipped are counted. A loss (-) larger than about half a percent of sales is worth investigating.",
        columns: [
          col("tank", "Tank"),
          col("fuel", "Fuel"),
          col("dips", "Dips", "number"),
          col("received", "Delivered", "litres"),
          col("sold", "Pump sales", "litres"),
          col("variance", "Gain / loss", "litres"),
          col("pct", "Gain / loss % of sales", "percent"),
        ],
        rows: summary,
      },
      {
        kind: "table",
        title: "Every dip",
        columns: [
          col("day", "Date", "date"),
          col("shift", "Shift"),
          col("tank", "Tank"),
          col("opening", "Opening", "litres"),
          col("received", "Delivered", "litres"),
          col("sold", "Pump sales", "litres"),
          col("expected", "Should hold", "litres"),
          col("dip", "Dip", "litres"),
          col("variance", "Gain / loss", "litres"),
        ],
        rows,
      },
    ],
  };
}

/* =========================
   DELIVERIES
========================= */

async function deliveriesReport(r: Range): Promise<Report> {
  const [items] = await pool.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(fr.received_at, '%Y-%m-%d %H:%i') AS received_at, fr.supplier_name, fr.receipt_number,
            fr.vehicle_number, t.name AS tank, ft.name AS fuel,
            fri.litres_ordered, fri.litres, fri.cost_per_litre, fri.total_cost
       FROM fuel_receipt_items fri
       INNER JOIN fuel_receipts fr ON fr.id = fri.receipt_id
       INNER JOIN tanks t ON t.id = fri.tank_id
       INNER JOIN fuel_types ft ON ft.id = fri.fuel_type_id
      WHERE fr.station_id = ? AND DATE(fr.received_at) BETWEEN ? AND ?
      ORDER BY fr.received_at, fr.id, fri.id`,
    [r.stationId, r.from, r.to]
  );

  const rows = items.map((i) => {
    const ordered = i.litres_ordered === null ? null : Number(i.litres_ordered);
    const litres = Number(i.litres);
    return {
      at: i.received_at as string,
      supplier: i.supplier_name as string,
      waybill: i.receipt_number as string,
      tanker: (i.vehicle_number as string | null) ?? "",
      tank: i.tank as string,
      fuel: i.fuel as string,
      ordered,
      received: litres,
      short: ordered === null ? null : round3(litres - ordered),
      cost: Number(i.total_cost),
    };
  });

  const suppliers = [...new Set(rows.map((x) => x.supplier))].sort();
  const bySupplier = suppliers.map((name) => {
    const mine = rows.filter((x) => x.supplier === name);
    return {
      supplier: name,
      waybills: new Set(mine.map((x) => x.waybill)).size,
      ordered: round3(mine.reduce((s, x) => s + (x.ordered ?? 0), 0)),
      received: round3(mine.reduce((s, x) => s + x.received, 0)),
      short: round3(mine.reduce((s, x) => s + (x.short ?? 0), 0)),
      cost: cents(mine.reduce((s, x) => s + x.cost, 0)),
    };
  });

  return {
    title: "Deliveries report",
    subtitle: period(r),
    sections: [
      {
        kind: "table",
        title: "By supplier",
        columns: [
          col("supplier", "Supplier"),
          col("waybills", "Waybills", "number"),
          col("ordered", "On waybills", "litres"),
          col("received", "Received", "litres"),
          col("short", "Short (-) / over (+)", "litres"),
          col("cost", "Cost", "money"),
        ],
        rows: bySupplier,
        totals: sumOf(bySupplier, ["waybills", "ordered", "received", "short", "cost"], { supplier: "Total" }),
      },
      {
        kind: "table",
        title: "Every delivery",
        columns: [
          col("at", "Received at"),
          col("supplier", "Supplier"),
          col("waybill", "Waybill"),
          col("tanker", "Tanker"),
          col("tank", "Tank"),
          col("ordered", "On waybill", "litres"),
          col("received", "Received", "litres"),
          col("short", "Short / over", "litres"),
          col("cost", "Cost", "money"),
        ],
        rows,
        totals: sumOf(rows, ["ordered", "received", "short", "cost"], { at: "Total" }),
      },
    ],
  };
}

/* =========================
   BANKING
========================= */

async function bankingReport(r: Range): Promise<Report> {
  const [closings] = await pool.query<RowDataPacket[]>(
    `SELECT s.id, DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS day, s.shift_type,
            sc.cash_submitted, sc.customer_cash, sc.office_expenses, sc.actual_cash, sc.cash_difference,
            COALESCE((SELECT SUM(d.amount) FROM bank_deposits d WHERE d.shift_id = s.id), 0) AS deposited
       FROM shifts s INNER JOIN shift_closings sc ON sc.shift_id = s.id
      WHERE s.station_id = ? AND s.shift_date BETWEEN ? AND ?
      ORDER BY s.shift_date, ${SHIFT_ORDER}`,
    [r.stationId, r.from, r.to]
  );

  const [deposits] = await pool.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(d.deposit_date, '%Y-%m-%d') AS day, d.bank_name, d.slip_number, d.amount,
            DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS shift_day, s.shift_type, u.full_name AS recorded_by
       FROM bank_deposits d
       LEFT JOIN shifts s ON s.id = d.shift_id
       LEFT JOIN users u ON u.id = d.recorded_by
      WHERE d.station_id = ? AND d.deposit_date BETWEEN ? AND ?
      ORDER BY d.deposit_date, d.id`,
    [r.stationId, r.from, r.to]
  );

  const shiftRows = closings.map((c) => {
    const counted = Number(c.actual_cash);
    const deposited = Number(c.deposited);
    return {
      day: c.day as string,
      shift: shiftName(c.shift_type as string),
      expected: cents(Number(c.cash_submitted) + Number(c.customer_cash) - Number(c.office_expenses)),
      counted,
      difference: Number(c.cash_difference),
      deposited,
      toBank: cents(counted - deposited),
    };
  });

  const depositRows = deposits.map((d) => ({
    day: d.day as string,
    bank: d.bank_name as string,
    slip: d.slip_number as string,
    forShift: d.shift_day ? `${d.shift_day} ${shiftName(d.shift_type as string)}` : "",
    recordedBy: (d.recorded_by as string | null) ?? "",
    amount: Number(d.amount),
  }));

  return {
    title: "Banking report",
    subtitle: period(r),
    sections: [
      {
        kind: "table",
        title: "Cash by closed shift",
        note: "Still to bank = cash counted at closing less deposits recorded against that shift.",
        columns: [
          col("day", "Date", "date"),
          col("shift", "Shift"),
          col("expected", "Should be in the box", "money"),
          col("counted", "Counted", "money"),
          col("difference", "Difference", "money"),
          col("deposited", "Banked", "money"),
          col("toBank", "Still to bank", "money"),
        ],
        rows: shiftRows,
        totals: sumOf(shiftRows, ["expected", "counted", "difference", "deposited", "toBank"], { day: "Total" }),
      },
      {
        kind: "table",
        title: "Deposits made",
        columns: [
          col("day", "Deposit date", "date"),
          col("bank", "Bank"),
          col("slip", "Slip"),
          col("forShift", "For shift"),
          col("recordedBy", "Recorded by"),
          col("amount", "Amount", "money"),
        ],
        rows: depositRows,
        totals: sumOf(depositRows, ["amount"], { day: "Total" }),
      },
    ],
  };
}

/* =========================
   CREDIT CUSTOMERS
========================= */

/** A payment taken during a shift belongs to that shift's day; otherwise the day it was received */
const PAID_ON = "COALESCE(ps.shift_date, DATE(cp.received_at))";

async function creditReport(r: Range): Promise<Report> {
  const [customers] = await pool.query<RowDataPacket[]>(
    `SELECT c.id, c.customer_code, c.name, c.credit_limit,
       COALESCE((SELECT SUM(cs.amount) FROM credit_sales cs INNER JOIN shifts s ON s.id = cs.shift_id
                  WHERE cs.customer_id = c.id AND s.shift_date < ?), 0)
     - COALESCE((SELECT SUM(cp.amount) FROM customer_payments cp LEFT JOIN shifts ps ON ps.id = cp.shift_id
                  WHERE cp.customer_id = c.id AND ${PAID_ON} < ?), 0) AS opening,
       COALESCE((SELECT SUM(cs.amount) FROM credit_sales cs INNER JOIN shifts s ON s.id = cs.shift_id
                  WHERE cs.customer_id = c.id AND s.shift_date BETWEEN ? AND ?), 0) AS sales,
       COALESCE((SELECT SUM(cp.amount) FROM customer_payments cp LEFT JOIN shifts ps ON ps.id = cp.shift_id
                  WHERE cp.customer_id = c.id AND ${PAID_ON} BETWEEN ? AND ?), 0) AS paid,
       (SELECT DATE_FORMAT(MAX(${PAID_ON}), '%Y-%m-%d') FROM customer_payments cp LEFT JOIN shifts ps ON ps.id = cp.shift_id
         WHERE cp.customer_id = c.id AND ${PAID_ON} <= ?) AS last_paid
     FROM customers c
     WHERE c.station_id = ?
     ORDER BY c.name`,
    [r.from, r.from, r.from, r.to, r.from, r.to, r.to, r.stationId]
  );

  const [sales] = await pool.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS day, c.name AS customer, cs.vehicle_number, cs.slip_number,
            ft.name AS fuel, cs.litres, cs.amount, a.full_name AS attendant, u.full_name AS approved_by
       FROM credit_sales cs
       INNER JOIN shifts s ON s.id = cs.shift_id
       INNER JOIN customers c ON c.id = cs.customer_id
       INNER JOIN fuel_types ft ON ft.id = cs.fuel_type_id
       LEFT JOIN attendants a ON a.id = cs.attendant_id
       LEFT JOIN users u ON u.id = cs.approved_by
      WHERE s.station_id = ? AND s.shift_date BETWEEN ? AND ?
      ORDER BY s.shift_date, cs.id`,
    [r.stationId, r.from, r.to]
  );

  const rows = customers
    .map((c) => {
      const opening = cents(Number(c.opening));
      const s = cents(Number(c.sales));
      const p = cents(Number(c.paid));
      const closing = cents(opening + s - p);
      return {
        code: (c.customer_code as string | null) ?? "",
        name: c.name as string,
        limit: Number(c.credit_limit),
        opening,
        sales: s,
        paid: p,
        closing,
        lastPaid: (c.last_paid as string | null) ?? "",
        status: closing > Number(c.credit_limit) ? "Over limit" : "",
      };
    })
    .filter((x) => x.opening || x.sales || x.paid || x.closing);

  const saleRows = sales.map((s) => ({
    day: s.day as string,
    customer: s.customer as string,
    vehicle: (s.vehicle_number as string | null) ?? "",
    slip: (s.slip_number as string | null) ?? "",
    fuel: s.fuel as string,
    litres: Number(s.litres),
    amount: Number(s.amount),
    attendant: (s.attendant as string | null) ?? "",
    overLimit: s.approved_by ? `Approved by ${s.approved_by}` : "",
  }));

  return {
    title: "Credit customers report",
    subtitle: period(r),
    sections: [
      {
        kind: "table",
        title: "Customer balances",
        note: `Owed at start is the balance before ${r.from}; owed at end is the balance after ${r.to}.`,
        columns: [
          col("code", "Code"),
          col("name", "Customer"),
          col("limit", "Credit limit", "money"),
          col("opening", "Owed at start", "money"),
          col("sales", "Credit sales", "money"),
          col("paid", "Paid", "money"),
          col("closing", "Owed at end", "money"),
          col("lastPaid", "Last payment", "date"),
          col("status", "Status"),
        ],
        rows,
        totals: sumOf(rows, ["opening", "sales", "paid", "closing"], { code: "Total" }),
      },
      {
        kind: "table",
        title: "Credit sales",
        columns: [
          col("day", "Date", "date"),
          col("customer", "Customer"),
          col("vehicle", "Vehicle"),
          col("slip", "Slip"),
          col("fuel", "Fuel"),
          col("litres", "Litres", "litres"),
          col("amount", "Amount", "money"),
          col("attendant", "Served by"),
          col("overLimit", "Over limit"),
        ],
        rows: saleRows,
        totals: sumOf(saleRows, ["litres", "amount"], { day: "Total" }),
      },
    ],
  };
}

/* =========================
   EXPENSES
========================= */

async function expensesReport(r: Range): Promise<Report> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS day, s.shift_type, e.description, e.category,
            e.paid_from, a.full_name AS attendant, u.full_name AS approved_by, e.amount
       FROM expenses e
       INNER JOIN shifts s ON s.id = e.shift_id
       LEFT JOIN attendants a ON a.id = e.attendant_id
       LEFT JOIN users u ON u.id = e.approved_by
      WHERE s.station_id = ? AND s.shift_date BETWEEN ? AND ?
      ORDER BY s.shift_date, ${SHIFT_ORDER}, e.id`,
    [r.stationId, r.from, r.to]
  );

  const list = rows.map((e) => ({
    day: e.day as string,
    shift: shiftName(e.shift_type as string),
    description: e.description as string,
    category: (e.category as string | null) ?? "",
    paidFrom: e.paid_from === "OFFICE_CASH" ? "Office cash" : `${e.attendant ?? "Attendant"}'s takings`,
    approvedBy: (e.approved_by as string | null) ?? "",
    amount: Number(e.amount),
  }));

  const categories = [...new Set(list.map((x) => x.category))].sort();
  const byCategory = categories.map((cat) => {
    const mine = list.filter((x) => x.category === cat);
    return {
      category: cat || "Uncategorised",
      count: mine.length,
      office: cents(mine.filter((x) => x.paidFrom === "Office cash").reduce((s, x) => s + x.amount, 0)),
      attendants: cents(mine.filter((x) => x.paidFrom !== "Office cash").reduce((s, x) => s + x.amount, 0)),
      total: cents(mine.reduce((s, x) => s + x.amount, 0)),
    };
  });

  return {
    title: "Expenses report",
    subtitle: period(r),
    sections: [
      {
        kind: "table",
        title: "By category",
        columns: [
          col("category", "Category"),
          col("count", "Expenses", "number"),
          col("office", "From office cash", "money"),
          col("attendants", "From attendants' takings", "money"),
          col("total", "Total", "money"),
        ],
        rows: byCategory,
        totals: sumOf(byCategory, ["count", "office", "attendants", "total"], { category: "Total" }),
      },
      {
        kind: "table",
        title: "Every expense",
        columns: [
          col("day", "Date", "date"),
          col("shift", "Shift"),
          col("description", "Description"),
          col("category", "Category"),
          col("paidFrom", "Paid from"),
          col("approvedBy", "Approved by"),
          col("amount", "Amount", "money"),
        ],
        rows: list,
        totals: sumOf(list, ["amount"], { day: "Total" }),
      },
    ],
  };
}

/* =========================
   PRICES
========================= */

async function pricesReport(r: Range): Promise<Report> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ft.name AS fuel, fp.price_per_litre,
            DATE_FORMAT(fp.effective_from, '%Y-%m-%d %H:%i') AS from_at,
            DATE_FORMAT(fp.effective_to, '%Y-%m-%d %H:%i') AS to_at
       FROM fuel_prices fp INNER JOIN fuel_types ft ON ft.id = fp.fuel_type_id
      WHERE fp.station_id = ?
        AND DATE(fp.effective_from) <= ?
        AND (fp.effective_to IS NULL OR DATE(fp.effective_to) >= ?)
      ORDER BY ft.id, fp.effective_from`,
    [r.stationId, r.to, r.from]
  );

  return {
    title: "Price history",
    subtitle: period(r),
    sections: [
      {
        kind: "table",
        title: "Prices in force",
        note: "Every price that applied at some point in the period. Prices are changed in Settings.",
        columns: [col("fuel", "Fuel"), col("price", "Price per litre", "money"), col("from", "From"), col("to", "Until")],
        rows: rows.map((p) => ({
          fuel: p.fuel as string,
          price: Number(p.price_per_litre),
          from: p.from_at as string,
          to: (p.to_at as string | null) ?? "Still current",
        })),
      },
    ],
  };
}

/* =========================
   SHIFT REPORT (one shift, everything)
========================= */

export async function shiftReport(shiftId: number): Promise<Report> {
  const [readings, rec, tanks, deliveries, credit] = await Promise.all([
    getShiftReadings(shiftId),
    getReconciliation(shiftId),
    getShiftTanks(shiftId),
    getDeliveries(shiftId),
    getShiftCreditSales(shiftId),
  ]);

  const [info] = await pool.query<RowDataPacket[]>(
    `SELECT st.name AS station, u.full_name AS opened_by
       FROM shifts s INNER JOIN stations st ON st.id = s.station_id
       LEFT JOIN users u ON u.id = s.manager_id
      WHERE s.id = ?`,
    [shiftId]
  );

  const t = rec.totals;
  const sh = rec.shift;
  const deposited = cents(rec.deposits.reduce((s, d) => s + d.amount, 0));

  const readingRows = readings.nozzles.map((n) => ({
    nozzle: n.nozzleName,
    attendant: n.attendantName,
    opening: n.opening,
    closing: n.closing,
    test: n.saved ? n.testLitres : null,
    litres: n.litresSold,
    price: n.unitPrice,
    amount: n.salesAmount,
  }));

  const attendantRows = rec.attendants.map((a) => ({
    name: a.name,
    expected: a.expected,
    cash: a.payments.cash,
    momo: a.payments.momo,
    card: a.payments.card,
    coupon: a.payments.coupon,
    credit: a.payments.credit,
    paidOut: a.attendantExpenses,
    variance: a.paymentsEntered ? a.variance : null,
  }));

  const sections: Section[] = [
    {
      kind: "pairs",
      title: "Summary",
      items: [
        { label: "Status", value: sh.status === "OPEN" ? "Open (not closed yet)" : "Closed", type: "text" },
        { label: "Opened by", value: (info[0]?.opened_by as string | null) ?? "", type: "text" },
        { label: "Closed by", value: rec.closing ? `${rec.closing.closedBy ?? ""}, ${rec.closing.closedAt.replace("T", " ")}` : "", type: "text" },
        { label: "Nozzle readings", value: `${rec.readings.entered} of ${rec.readings.assigned}`, type: "text" },
        { label: "Pump sales", value: t.expected, type: "money" },
        { label: "Cash from attendants", value: t.cash, type: "money" },
        { label: "Mobile money", value: t.momo, type: "money" },
        { label: "Card", value: t.card, type: "money" },
        { label: "Coupons", value: t.coupon, type: "money" },
        { label: "Credit sales", value: t.credit, type: "money" },
        { label: "Paid out by attendants", value: t.attendantExpenses, type: "money" },
        { label: "Attendants short (-) / over (+)", value: t.variance, type: "money" },
        { label: "Account customers paid in cash", value: t.customerCash, type: "money" },
        { label: "Office expenses", value: t.officeExpenses, type: "money" },
        { label: "Cash that should be in the box", value: t.expectedCash, type: "money" },
        { label: "Cash counted", value: rec.closing ? rec.closing.cashCounted : null, type: "money" },
        { label: "Cash difference", value: rec.closing ? rec.closing.cashDifference : null, type: "money" },
        { label: "Banked", value: deposited, type: "money" },
        ...(rec.closing?.notes ? [{ label: "Closing note", value: rec.closing.notes, type: "text" as ColumnType }] : []),
      ],
    },
    {
      kind: "table",
      title: "Meter readings",
      columns: [
        col("nozzle", "Nozzle"),
        col("attendant", "Attendant"),
        col("opening", "Opening", "litres"),
        col("closing", "Closing", "litres"),
        col("test", "Pump test", "litres"),
        col("litres", "Litres sold", "litres"),
        col("price", "Price", "money"),
        col("amount", "Amount", "money"),
      ],
      rows: readingRows,
      totals: sumOf(readingRows, ["test", "litres", "amount"], { nozzle: "Total" }),
    },
    {
      kind: "table",
      title: "Attendants",
      columns: [
        col("name", "Attendant"),
        col("expected", "Should have", "money"),
        col("cash", "Cash", "money"),
        col("momo", "MoMo", "money"),
        col("card", "Card", "money"),
        col("coupon", "Coupon", "money"),
        col("credit", "Credit", "money"),
        col("paidOut", "Paid out", "money"),
        col("variance", "Short / over", "money"),
      ],
      rows: attendantRows,
      totals: sumOf(attendantRows, ["expected", "cash", "momo", "card", "coupon", "credit", "paidOut", "variance"], { name: "Total" }),
    },
  ];

  if (credit.length) {
    const rows = credit.map((c) => ({
      customer: c.customerName,
      attendant: c.attendantName ?? "",
      fuel: c.fuelName,
      litres: c.litres,
      vehicle: [c.vehicleNumber, c.slipNumber].filter(Boolean).join(" · "),
      amount: c.amount,
    }));
    sections.push({
      kind: "table",
      title: "Credit sales",
      columns: [col("customer", "Customer"), col("attendant", "Served by"), col("fuel", "Fuel"), col("litres", "Litres", "litres"), col("vehicle", "Vehicle / slip"), col("amount", "Amount", "money")],
      rows,
      totals: sumOf(rows, ["litres", "amount"], { customer: "Total" }),
    });
  }

  if (rec.expenses.length) {
    const rows = rec.expenses.map((e) => ({
      description: e.description,
      category: e.category,
      paidFrom: e.paidFrom === "OFFICE_CASH" ? "Office cash" : `${e.attendantName}'s takings`,
      approvedBy: e.approvedBy ?? "",
      amount: e.amount,
    }));
    sections.push({
      kind: "table",
      title: "Expenses",
      columns: [col("description", "Description"), col("category", "Category"), col("paidFrom", "Paid from"), col("approvedBy", "Approved by"), col("amount", "Amount", "money")],
      rows,
      totals: sumOf(rows, ["amount"], { description: "Total" }),
    });
  }

  sections.push({
    kind: "table",
    title: "Tanks",
    columns: [
      col("tank", "Tank"),
      col("opening", "Opening", "litres"),
      col("received", "Delivered", "litres"),
      col("sold", "Pump sales", "litres"),
      col("expected", "Should hold", "litres"),
      col("dip", "Dip", "litres"),
      col("variance", "Gain / loss", "litres"),
    ],
    rows: tanks.tanks.map((k) => ({
      tank: k.name,
      opening: k.opening,
      received: k.received,
      sold: k.sold,
      expected: k.expected,
      dip: k.dip,
      variance: k.variance,
    })),
  });

  if (deliveries.length) {
    const rows = deliveries.flatMap((d) =>
      d.items.map((i) => ({
        waybill: d.waybillNumber,
        supplier: d.supplierName,
        tank: i.tankName,
        ordered: i.litresOrdered,
        received: i.litresReceived,
        short: i.shortage,
      }))
    );
    sections.push({
      kind: "table",
      title: "Deliveries",
      columns: [col("waybill", "Waybill"), col("supplier", "Supplier"), col("tank", "Tank"), col("ordered", "On waybill", "litres"), col("received", "Received", "litres"), col("short", "Short / over", "litres")],
      rows,
      totals: sumOf(rows, ["ordered", "received", "short"], { waybill: "Total" }),
    });
  }

  if (rec.deposits.length) {
    const rows = rec.deposits.map((d) => ({ day: d.depositDate, bank: d.bankName, slip: d.slipNumber, amount: d.amount }));
    sections.push({
      kind: "table",
      title: "Bank deposits",
      columns: [col("day", "Date", "date"), col("bank", "Bank"), col("slip", "Slip"), col("amount", "Amount", "money")],
      rows,
      totals: sumOf(rows, ["amount"], { day: "Total" }),
    });
  }

  return {
    title: "Shift report",
    subtitle: `${info[0]?.station ?? ""} · ${sh.shiftDate} · ${shiftName(sh.shiftType)} shift`,
    sections,
  };
}

/* =========================
   ENTRY POINT
========================= */

const RANGE_REPORTS: Record<string, (r: Range) => Promise<Report>> = {
  sales: salesReport,
  attendants: attendantsReport,
  stock: stockReport,
  deliveries: deliveriesReport,
  banking: bankingReport,
  credit: creditReport,
  expenses: expensesReport,
  prices: pricesReport,
};

export const REPORT_TYPES = ["shift", ...Object.keys(RANGE_REPORTS)];

export async function rangeReport(type: string, range: Range): Promise<Report> {
  const build = RANGE_REPORTS[type];
  if (!build) throw new HttpError("Unknown report", 404);
  return build(range);
}
