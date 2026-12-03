import type { RowDataPacket } from "mysql2/promise";

import pool from "../config/database";
import { getReconciliation } from "./settlementService";
import { getShiftTanks } from "./tankService";

/*
  Alerts for the bell. Nothing is stored: every alert is worked out from the
  station's data each time, so it disappears by itself once the problem is
  fixed (a tank refilled, a shift closed, a customer pays). Each alert has a
  stable id so the app can remember which ones a person has already seen.

  The browser shows the words; the server sends what happened and the numbers.
*/

export type Severity = "danger" | "warning" | "info";

export type Alert =
  | { kind: "tank-level"; level: "low" | "warning"; tankId: number; tank: string; pct: number; litres: number; capacity: number; shiftDate: string; shiftType: string }
  | { kind: "shift-left-open"; shiftId: number; shiftDate: string; shiftType: string }
  | { kind: "readings-missing"; shiftId: number; shiftDate: string; shiftType: string; entered: number; assigned: number }
  | { kind: "attendant-short"; shiftId: number; shiftDate: string; shiftType: string; attendant: string; amount: number }
  | { kind: "cash-short"; shiftId: number; shiftDate: string; shiftType: string; amount: number }
  | { kind: "tank-loss"; shiftId: number; shiftDate: string; shiftType: string; tank: string; litres: number; pct: number }
  | { kind: "over-credit-limit"; customerId: number; customer: string; balance: number; limit: number };

export type Notification = Alert & { id: string; severity: Severity; link: string; sortKey: string };

type Role = "ADMIN" | "MANAGER" | "SUPERVISOR" | "ACCOUNTANT" | "ATTENDANT";

const MONEY_ROLES: Role[] = ["ADMIN", "MANAGER", "SUPERVISOR", "ACCOUNTANT"];
const ACCOUNT_ROLES: Role[] = ["ADMIN", "MANAGER", "ACCOUNTANT"];
const SHIFT_ORDER = "FIELD(s.shift_type, 'MORNING', 'AFTERNOON', 'NIGHT')";

/** Closed shifts looked back over for shortages and tank losses */
const RECENT_CLOSED = 3;
/** A tank loss below both of these is normal (heat, rounding) and not worth an alert */
const LOSS_MIN_LITRES = 20;
const LOSS_MIN_PCT = 0.5;

const SEVERITY_RANK: Record<Severity, number> = { danger: 0, warning: 1, info: 2 };

export async function getNotifications(stationId: number, role: Role, today: string): Promise<Notification[]> {
  const out: Notification[] = [];
  const add = (n: Notification) => out.push(n);
  const money = MONEY_ROLES.includes(role);

  /* ----- tanks running low (everyone) ----- */
  const [levels] = await pool.query<RowDataPacket[]>(
    `SELECT t.id, COALESCE(NULLIF(t.name, ''), CONCAT('Tank ', t.tank_number)) AS name,
            t.capacity_litres, t.low_level_pct, t.warning_level_pct,
            tr.dip_litres, tr.shift_id, DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS shift_date, s.shift_type
       FROM tanks t
       JOIN tank_readings tr ON tr.tank_id = t.id
       JOIN shifts s ON s.id = tr.shift_id
      WHERE t.station_id = ? AND t.active = 1
      ORDER BY t.id, s.shift_date DESC, ${SHIFT_ORDER} DESC, s.id DESC`,
    [stationId]
  );
  const seenTank = new Set<number>();
  for (const r of levels) {
    if (seenTank.has(r.id)) continue;
    seenTank.add(r.id);
    const capacity = Number(r.capacity_litres);
    if (!capacity) continue;
    const litres = Number(r.dip_litres);
    const pct = Math.round((litres / capacity) * 1000) / 10;
    const level = pct <= Number(r.low_level_pct) ? "low" : pct <= Number(r.warning_level_pct) ? "warning" : null;
    if (!level) continue;
    add({
      kind: "tank-level",
      id: `tank-level:${r.id}:${level}:${r.shift_id}`,
      severity: level === "low" ? "danger" : "warning",
      link: "/tank-management",
      sortKey: r.shift_date,
      level,
      tankId: r.id,
      tank: r.name,
      pct,
      litres,
      capacity,
      shiftDate: r.shift_date,
      shiftType: r.shift_type,
    });
  }

  /* ----- open shifts: left open from an earlier day, or missing readings ----- */
  if (money) {
    const [open] = await pool.query<RowDataPacket[]>(
      `SELECT s.id, DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS shift_date, s.shift_type,
              (SELECT COUNT(*) FROM shift_assignments sa WHERE sa.shift_id = s.id) AS assigned,
              (SELECT COUNT(*) FROM pump_readings pr WHERE pr.shift_id = s.id) AS entered
         FROM shifts s
        WHERE s.station_id = ? AND s.status = 'OPEN'
        ORDER BY s.shift_date, ${SHIFT_ORDER}`,
      [stationId]
    );
    for (const r of open) {
      if (r.shift_date < today) {
        add({
          kind: "shift-left-open",
          id: `shift-left-open:${r.id}`,
          severity: "warning",
          link: `/shift-closing?shift=${r.id}`,
          sortKey: r.shift_date,
          shiftId: r.id,
          shiftDate: r.shift_date,
          shiftType: r.shift_type,
        });
        const assigned = Number(r.assigned);
        const entered = Number(r.entered);
        if (assigned > 0 && entered < assigned) {
          add({
            kind: "readings-missing",
            id: `readings-missing:${r.id}:${entered}`,
            severity: "info",
            link: `/daily-entry?shift=${r.id}`,
            sortKey: r.shift_date,
            shiftId: r.id,
            shiftDate: r.shift_date,
            shiftType: r.shift_type,
            entered,
            assigned,
          });
        }
      }
    }
  }

  /* ----- the last few closed shifts: shortages, cash box, tank losses ----- */
  const [closed] = await pool.query<RowDataPacket[]>(
    `SELECT s.id, DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS shift_date, s.shift_type, c.cash_difference
       FROM shifts s JOIN shift_closings c ON c.shift_id = s.id
      WHERE s.station_id = ? AND s.status <> 'OPEN'
      ORDER BY s.shift_date DESC, ${SHIFT_ORDER} DESC, s.id DESC
      LIMIT ${RECENT_CLOSED}`,
    [stationId]
  );

  for (const s of closed) {
    const base = { shiftId: s.id as number, shiftDate: s.shift_date as string, shiftType: s.shift_type as string };

    if (money) {
      const rec = await getReconciliation(s.id);
      for (const a of rec.attendants) {
        if (a.variance < 0) {
          add({
            kind: "attendant-short",
            id: `attendant-short:${s.id}:${a.attendantId}`,
            severity: "danger",
            link: `/shift-closing?shift=${s.id}`,
            sortKey: s.shift_date,
            ...base,
            attendant: a.name,
            amount: -a.variance,
          });
        }
      }
      const cashDiff = Number(s.cash_difference);
      if (cashDiff < 0) {
        add({
          kind: "cash-short",
          id: `cash-short:${s.id}`,
          severity: "danger",
          link: `/shift-closing?shift=${s.id}`,
          sortKey: s.shift_date,
          ...base,
          amount: -cashDiff,
        });
      }
    }

    const tanks = await getShiftTanks(s.id);
    for (const t of tanks.tanks) {
      if (t.variance === null || t.variance >= 0) continue;
      const loss = -t.variance;
      const basis = t.sold > 0 ? t.sold : t.expected ?? 0;
      const pct = basis > 0 ? Math.round((loss / basis) * 1000) / 10 : 0;
      if (loss < LOSS_MIN_LITRES && pct < LOSS_MIN_PCT) continue;
      add({
        kind: "tank-loss",
        id: `tank-loss:${s.id}:${t.tankId}`,
        severity: pct >= 1 ? "danger" : "warning",
        link: `/tank-management?shift=${s.id}`,
        sortKey: s.shift_date,
        ...base,
        tank: t.name,
        litres: loss,
        pct,
      });
    }
  }

  /* ----- customers owing more than their limit ----- */
  if (ACCOUNT_ROLES.includes(role)) {
    const [over] = await pool.query<RowDataPacket[]>(
      `SELECT * FROM (
         SELECT c.id, c.name, c.credit_limit,
                COALESCE((SELECT SUM(cs.amount) FROM credit_sales cs WHERE cs.customer_id = c.id), 0)
              - COALESCE((SELECT SUM(cp.amount) FROM customer_payments cp WHERE cp.customer_id = c.id), 0) AS balance
           FROM customers c
          WHERE c.station_id = ? AND c.active = 1 AND c.credit_limit > 0
       ) x WHERE x.balance > x.credit_limit
       ORDER BY x.balance - x.credit_limit DESC`,
      [stationId]
    );
    for (const r of over) {
      const balance = Number(r.balance);
      add({
        kind: "over-credit-limit",
        // a new alert each time the debt grows past what was already seen
        id: `over-credit-limit:${r.id}:${Math.round(balance)}`,
        severity: "warning",
        link: `/customer-accounts?customer=${r.id}`,
        sortKey: today,
        customerId: r.id,
        customer: r.name,
        balance,
        limit: Number(r.credit_limit),
      });
    }
  }

  // Most serious first, then newest
  return out.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.sortKey.localeCompare(a.sortKey));
}
