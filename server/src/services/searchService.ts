import type { RowDataPacket } from "mysql2/promise";

import pool from "../config/database";

/*
  One search box for the whole station. Looks through credit customers,
  attendants, staff accounts (managers only), shifts and fuel deliveries.
  Each list is capped so the answer stays small and fast on mobile data.
*/

const PER_GROUP = 6;
const SHIFT_ORDER = "FIELD(s.shift_type, 'MORNING', 'AFTERNOON', 'NIGHT')";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const SHIFT_TYPES = ["MORNING", "AFTERNOON", "NIGHT"];

export interface SearchHit {
  id: number;
  title: string;
  detail: string;
}

export interface SearchResults {
  customers: SearchHit[];
  attendants: SearchHit[];
  users: SearchHit[];
  shifts: SearchHit[];
  deliveries: SearchHit[];
}

/** Escapes % and _ so a search for "50%" means the text "50%". */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Reads a date out of what was typed: "2026-11-20", "20/11/2026", "20/11",
 * "20 nov", "nov 20", "20 nov 2026". Returns YYYY-MM-DD or a YYYY-MM-% pattern
 * for "nov 2026", or null.
 */
export function parseDate(q: string, today = new Date()): { exact?: string; month?: string } | null {
  const s = q.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  const year = today.getFullYear();
  const pad = (n: number) => String(n).padStart(2, "0");
  const ok = (y: number, m: number, d: number) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  };
  const exact = (y: number, m: number, d: number) => (ok(y, m, d) ? { exact: `${y}-${pad(m)}-${pad(d)}` } : null);

  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return exact(+m[1], +m[2], +m[3]);

  m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/); // day/month(/year), as written in Ghana
  if (m) return exact(m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : year, +m[2], +m[1]);

  const month = (w: string) => MONTHS.findIndex((x) => w.startsWith(x)) + 1;

  m = s.match(/^(\d{1,2}) ([a-z]{3,})(?: (\d{4}))?$/);
  if (m && month(m[2])) return exact(m[3] ? +m[3] : year, month(m[2]), +m[1]);

  m = s.match(/^([a-z]{3,}) (\d{1,2})(?: (\d{4}))?$/);
  if (m && month(m[1])) return exact(m[3] ? +m[3] : year, month(m[1]), +m[2]);

  m = s.match(/^([a-z]{3,})(?: (\d{4}))?$/);
  if (m && month(m[1]) && m[1].length >= 3) return { month: `${m[2] ? +m[2] : year}-${pad(month(m[1]))}-%` };

  return null;
}

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const titleCase = (t: string) => t.charAt(0) + t.slice(1).toLowerCase();

export async function search(stationId: number, rawQuery: string, canSeeStaff: boolean): Promise<SearchResults> {
  const q = rawQuery.trim().slice(0, 80);
  const empty: SearchResults = { customers: [], attendants: [], users: [], shifts: [], deliveries: [] };
  if (q.length < 2) return empty;

  const pattern = like(q);

  const customers = pool.query<RowDataPacket[]>(
    `SELECT c.id, c.name, c.customer_code, c.phone, c.active,
            COALESCE((SELECT SUM(cs.amount) FROM credit_sales cs WHERE cs.customer_id = c.id), 0)
          - COALESCE((SELECT SUM(cp.amount) FROM customer_payments cp WHERE cp.customer_id = c.id), 0) AS balance
       FROM customers c
      WHERE c.station_id = ? AND (c.name LIKE ? OR c.customer_code LIKE ? OR c.phone LIKE ?)
      ORDER BY c.active DESC, (c.name LIKE ?) DESC, c.name
      LIMIT ${PER_GROUP}`,
    [stationId, pattern, pattern, pattern, like(q).replace(/^%/, "")]
  );

  const attendants = pool.query<RowDataPacket[]>(
    `SELECT id, full_name, employee_number, phone, active
       FROM attendants
      WHERE station_id = ? AND (full_name LIKE ? OR employee_number LIKE ? OR phone LIKE ?)
      ORDER BY active DESC, full_name
      LIMIT ${PER_GROUP}`,
    [stationId, pattern, pattern, pattern]
  );

  const users = canSeeStaff
    ? pool.query<RowDataPacket[]>(
        `SELECT id, full_name, email, role, active
           FROM users
          WHERE (station_id = ? OR station_id IS NULL) AND (full_name LIKE ? OR email LIKE ?)
          ORDER BY active DESC, full_name
          LIMIT ${PER_GROUP}`,
        [stationId, pattern, pattern]
      )
    : Promise.resolve([[]] as unknown as [RowDataPacket[]]);

  // Shifts: by date ("20 nov", "20/11", "2026-11-20", "nov"), optionally with a shift name
  const words = q.toUpperCase().split(/\s+/);
  const typeWord = SHIFT_TYPES.find((t) => words.some((w) => w.length >= 3 && t.startsWith(w)));
  const dateText = q
    .split(/\s+/)
    .filter((w) => !(w.length >= 3 && SHIFT_TYPES.some((t) => t.startsWith(w.toUpperCase()))))
    .join(" ");
  const date = dateText ? parseDate(dateText) : null;
  const shifts =
    date || typeWord
      ? pool.query<RowDataPacket[]>(
          `SELECT s.id, DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS shift_date, s.shift_type, s.status
             FROM shifts s
            WHERE s.station_id = ?
              ${date?.exact ? "AND s.shift_date = ?" : ""}
              ${date?.month ? "AND DATE_FORMAT(s.shift_date, '%Y-%m-%d') LIKE ?" : ""}
              ${typeWord ? "AND s.shift_type = ?" : ""}
            ORDER BY s.shift_date DESC, ${SHIFT_ORDER} DESC
            LIMIT ${PER_GROUP}`,
          [stationId, ...(date?.exact ? [date.exact] : []), ...(date?.month ? [date.month] : []), ...(typeWord ? [typeWord] : [])]
        )
      : Promise.resolve([[]] as unknown as [RowDataPacket[]]);

  const deliveries = pool.query<RowDataPacket[]>(
    `SELECT fr.id, fr.shift_id, fr.receipt_number, fr.supplier_name, fr.vehicle_number,
            DATE_FORMAT(fr.received_at, '%Y-%m-%d') AS received_on,
            COALESCE(SUM(fri.litres), 0) AS litres
       FROM fuel_receipts fr
       LEFT JOIN fuel_receipt_items fri ON fri.receipt_id = fr.id
      WHERE fr.station_id = ? AND (fr.receipt_number LIKE ? OR fr.supplier_name LIKE ?
            OR fr.vehicle_number LIKE ? OR fr.driver_name LIKE ?)
      GROUP BY fr.id
      ORDER BY fr.received_at DESC
      LIMIT ${PER_GROUP}`,
    [stationId, pattern, pattern, pattern, pattern]
  );

  const [[c], [a], [u], [s], [d]] = await Promise.all([customers, attendants, users, shifts, deliveries]);

  return {
    customers: c.map((r) => ({
      id: r.id,
      title: r.name,
      detail: [r.customer_code, `owes ${money(Number(r.balance))}`, r.active ? "" : "inactive"].filter(Boolean).join(" · "),
    })),
    attendants: a.map((r) => ({
      id: r.id,
      title: r.full_name,
      detail: [r.employee_number, r.phone, r.active ? "" : "inactive"].filter(Boolean).join(" · "),
    })),
    users: u.map((r) => ({
      id: r.id,
      title: r.full_name,
      detail: [r.email, titleCase(r.role), r.active ? "" : "inactive"].filter(Boolean).join(" · "),
    })),
    shifts: s.map((r) => ({
      id: r.id,
      title: r.shift_date,
      detail: `${titleCase(r.shift_type)} · ${r.status === "OPEN" ? "open" : "closed"}`,
    })),
    deliveries: d.map((r) => ({
      id: r.shift_id ?? r.id,
      title: `Waybill ${r.receipt_number}`,
      detail: [r.supplier_name, r.vehicle_number, r.received_on, `${Number(r.litres).toLocaleString("en-US")} L`]
        .filter(Boolean)
        .join(" · "),
    })),
  };
}
