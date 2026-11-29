import type { RowDataPacket } from "mysql2/promise";

import pool from "../config/database";
import { HttpError } from "../utils/httpError";

/** Sorts shifts in the order they happen: by date, then morning/afternoon/night */
const SHIFT_ORDER = "FIELD(s.shift_type, 'MORNING', 'AFTERNOON', 'NIGHT')";


interface ShiftRow extends RowDataPacket {
  id: number;
  station_id: number;
  shift_date: string;
  shift_type: "MORNING" | "AFTERNOON" | "NIGHT";
  status: "OPEN" | "CLOSED" | "LOCKED";
}

async function getShift(shiftId: number): Promise<ShiftRow> {
  const [rows] = await pool.query<ShiftRow[]>(
    `SELECT id, station_id, DATE_FORMAT(shift_date, '%Y-%m-%d') AS shift_date,
            shift_type, status
       FROM shifts WHERE id = ?`,
    [shiftId]
  );

  if (rows.length === 0) throw new HttpError("Shift not found", 404);
  return rows[0];
}

/**
 * For each nozzle, the closing reading of the nearest shift before (or after)
 * this one that has a reading. Shifts are ordered by date, type, then id.
 */
async function neighbourReadings(
  shift: ShiftRow,
  nozzleIds: number[],
  direction: "before" | "after"
): Promise<Map<number, { opening: number; closing: number; shiftId: number }>> {
  const result = new Map<number, { opening: number; closing: number; shiftId: number }>();
  if (nozzleIds.length === 0) return result;

  const cmp = direction === "before" ? "<" : ">";
  const sort = direction === "before" ? "DESC" : "ASC";

  const [rows] = await pool.query<RowDataPacket[]>(
    `
      SELECT pr.nozzle_id, pr.opening_reading, pr.closing_reading, s.id AS shift_id
      FROM pump_readings pr
      INNER JOIN shifts s ON s.id = pr.shift_id
      WHERE pr.nozzle_id IN (?)
        AND s.station_id = ?
        AND (
          s.shift_date ${cmp} ?
          OR (s.shift_date = ? AND ${SHIFT_ORDER} ${cmp} FIELD(?, 'MORNING', 'AFTERNOON', 'NIGHT'))
          OR (s.shift_date = ? AND s.shift_type = ? AND s.id ${cmp} ?)
        )
      ORDER BY s.shift_date ${sort}, ${SHIFT_ORDER} ${sort}, s.id ${sort}
    `,
    [
      nozzleIds,
      shift.station_id,
      shift.shift_date,
      shift.shift_date,
      shift.shift_type,
      shift.shift_date,
      shift.shift_type,
      shift.id,
    ]
  );

  for (const r of rows) {
    const nozzleId = r.nozzle_id as number;
    if (!result.has(nozzleId)) {
      result.set(nozzleId, {
        opening: Number(r.opening_reading),
        closing: Number(r.closing_reading),
        shiftId: r.shift_id as number,
      });
    }
  }

  return result;
}

/** The price in force right now for each fuel at this station */
async function currentPrices(stationId: number): Promise<Map<number, number>> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT fuel_type_id, price_per_litre FROM fuel_prices
      WHERE station_id = ? AND effective_to IS NULL`,
    [stationId]
  );

  return new Map(rows.map((r) => [r.fuel_type_id as number, Number(r.price_per_litre)]));
}

/* =========================
   READ
========================= */

export async function getShiftReadings(shiftId: number) {
  const shift = await getShift(shiftId);

  const [assigned] = await pool.query<RowDataPacket[]>(
    `
      SELECT
        sa.nozzle_id, n.name AS nozzle_name, n.nozzle_number, n.tank_id,
        p.id AS pump_id, p.pump_number, p.name AS pump_name,
        ft.id AS fuel_type_id, ft.code AS fuel_code, ft.name AS fuel_name,
        a.id AS attendant_id, a.full_name AS attendant_name,
        pr.opening_reading, pr.closing_reading, pr.test_litres,
        pr.unit_price, pr.litres_sold, pr.sales_amount
      FROM shift_assignments sa
      INNER JOIN nozzles n ON n.id = sa.nozzle_id
      INNER JOIN pumps p ON p.id = n.pump_id
      INNER JOIN fuel_types ft ON ft.id = n.fuel_type_id
      INNER JOIN attendants a ON a.id = sa.attendant_id
      LEFT JOIN pump_readings pr
        ON pr.shift_id = sa.shift_id AND pr.nozzle_id = sa.nozzle_id
      WHERE sa.shift_id = ?
      ORDER BY p.pump_number, n.nozzle_number
    `,
    [shiftId]
  );

  const nozzleIds = assigned.map((r) => r.nozzle_id as number);
  const previous = await neighbourReadings(shift, nozzleIds, "before");
  const prices = await currentPrices(shift.station_id);

  const [unassigned] = await pool.query<RowDataPacket[]>(
    `
      SELECT COUNT(*) AS n
      FROM nozzles n
      INNER JOIN pumps p ON p.id = n.pump_id
      WHERE p.station_id = ? AND p.active = 1 AND n.active = 1
        AND n.id NOT IN (SELECT nozzle_id FROM shift_assignments WHERE shift_id = ?)
    `,
    [shift.station_id, shiftId]
  );

  const nozzles = assigned.map((r) => {
    const saved = r.closing_reading !== null;
    const prev = previous.get(r.nozzle_id as number);

    return {
      nozzleId: r.nozzle_id as number,
      nozzleName: (r.nozzle_name as string) || `Nozzle ${r.nozzle_number}`,
      pumpId: r.pump_id as number,
      pumpNumber: r.pump_number as number,
      pumpName: (r.pump_name as string) || `Pump ${r.pump_number}`,
      tankId: (r.tank_id as number | null) ?? null,
      fuelCode: r.fuel_code as string,
      fuelName: r.fuel_name as string,
      attendantId: r.attendant_id as number,
      attendantName: r.attendant_name as string,
      previousClosing: prev ? prev.closing : null,
      saved,
      opening: saved ? Number(r.opening_reading) : prev ? prev.closing : null,
      closing: saved ? Number(r.closing_reading) : null,
      testLitres: saved ? Number(r.test_litres) : 0,
      // A saved reading keeps the price it was sold at; otherwise today's price
      unitPrice: saved
        ? Number(r.unit_price)
        : prices.get(r.fuel_type_id as number) ?? null,
      litresSold: saved ? Number(r.litres_sold) : null,
      salesAmount: saved ? Number(r.sales_amount) : null,
    };
  });

  return {
    shift: {
      id: shift.id,
      shiftDate: shift.shift_date,
      shiftType: shift.shift_type,
      status: shift.status,
    },
    nozzles,
    unassignedNozzles: Number(unassigned[0].n),
  };
}

/* =========================
   WRITE
========================= */

export interface ReadingInput {
  nozzleId: number;
  opening: number;
  closing: number;
  testLitres: number;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export async function saveShiftReadings(
  shiftId: number,
  readings: ReadingInput[],
  user: { id: number; role: string }
) {
  const shift = await getShift(shiftId);

  if (shift.status !== "OPEN") {
    throw new HttpError("This shift is closed. Its readings can no longer be changed.", 409);
  }

  const current = await getShiftReadings(shiftId);
  const byNozzle = new Map(current.nozzles.map((n) => [n.nozzleId, n]));

  const nozzleIds = readings.map((r) => r.nozzleId);
  const next = await neighbourReadings(shift, nozzleIds, "after");
  const canOverride = user.role === "ADMIN" || user.role === "MANAGER";

  for (const r of readings) {
    const row = byNozzle.get(r.nozzleId);

    if (!row) {
      throw new HttpError("One of the nozzles is not part of this shift.");
    }

    const name = row.nozzleName;
    const opening = round3(r.opening);
    const closing = round3(r.closing);
    const test = round3(r.testLitres);

    if (closing < opening) {
      throw new HttpError(
        `${name}: the closing reading (${closing}) is lower than the opening reading (${opening}).`
      );
    }

    if (test > closing - opening) {
      throw new HttpError(
        `${name}: the pump test litres (${test}) are more than the ${round3(closing - opening)} litres the meter moved.`
      );
    }

    if (
      row.previousClosing !== null &&
      opening !== round3(row.previousClosing) &&
      !canOverride
    ) {
      throw new HttpError(
        `${name}: the opening reading must be ${row.previousClosing}, the closing reading of the previous shift. Only a manager can change it.`
      );
    }

    const after = next.get(r.nozzleId);

    if (after && round3(after.opening) !== closing) {
      throw new HttpError(
        `${name}: a later shift already starts from ${after.opening}. ` +
          `Saving ${closing} here would break the chain of readings. Correct the later shift first.`,
        409
      );
    }

    if (!row.saved && row.unitPrice === null) {
      throw new HttpError(
        `There is no price for ${row.fuelName}. Set it in Settings first.`
      );
    }
  }

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    for (const r of readings) {
      const row = byNozzle.get(r.nozzleId)!;

      // unit_price is not in the UPDATE list: a reading keeps the price it was first saved at
      await conn.query(
        `
          INSERT INTO pump_readings
            (shift_id, nozzle_id, attendant_id, opening_reading, closing_reading,
             test_litres, unit_price, recorded_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            attendant_id = VALUES(attendant_id),
            opening_reading = VALUES(opening_reading),
            closing_reading = VALUES(closing_reading),
            test_litres = VALUES(test_litres),
            recorded_by = VALUES(recorded_by)
        `,
        [
          shiftId,
          r.nozzleId,
          row.attendantId,
          round3(r.opening),
          round3(r.closing),
          round3(r.testLitres),
          row.unitPrice,
          user.id,
        ]
      );
    }

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  return getShiftReadings(shiftId);
}

/* =========================
   DAILY TOTALS
========================= */

export async function getDailySales(stationId: number, date: string) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `
      SELECT ft.code, ft.name,
             COALESCE(SUM(pr.litres_sold), 0) AS litres,
             COALESCE(SUM(pr.sales_amount), 0) AS amount
      FROM pump_readings pr
      INNER JOIN shifts s ON s.id = pr.shift_id
      INNER JOIN nozzles n ON n.id = pr.nozzle_id
      INNER JOIN fuel_types ft ON ft.id = n.fuel_type_id
      WHERE s.station_id = ? AND s.shift_date = ?
      GROUP BY ft.id, ft.code, ft.name
      ORDER BY ft.id
    `,
    [stationId, date]
  );

  const byFuel = rows.map((r) => ({
    code: r.code as string,
    name: r.name as string,
    litres: Number(r.litres),
    amount: Number(r.amount),
  }));

  return {
    date,
    totalLitres: byFuel.reduce((s, f) => s + f.litres, 0),
    totalSales: byFuel.reduce((s, f) => s + f.amount, 0),
    byFuel,
  };
}
