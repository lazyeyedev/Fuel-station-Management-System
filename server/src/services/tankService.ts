import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";

import pool from "../config/database";
import { HttpError } from "../utils/httpError";

const SHIFT_ORDER = "FIELD(s.shift_type, 'MORNING', 'AFTERNOON', 'NIGHT')";
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const cents = (n: number) => Math.round(n * 100) / 100;

interface ShiftRow extends RowDataPacket {
  id: number;
  station_id: number;
  shift_date: string;
  shift_type: "MORNING" | "AFTERNOON" | "NIGHT";
  status: "OPEN" | "CLOSED" | "LOCKED";
}

async function getShift(shiftId: number): Promise<ShiftRow> {
  const [rows] = await pool.query<ShiftRow[]>(
    `SELECT id, station_id, DATE_FORMAT(shift_date, '%Y-%m-%d') AS shift_date, shift_type, status
       FROM shifts WHERE id = ?`,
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

/** Nearest dip before (or after) this shift for each tank */
async function neighbourDips(shift: ShiftRow, direction: "before" | "after") {
  const cmp = direction === "before" ? "<" : ">";
  const sort = direction === "before" ? "DESC" : "ASC";

  const [rows] = await pool.query<RowDataPacket[]>(
    `
      SELECT tr.tank_id, tr.opening_litres, tr.dip_litres
      FROM tank_readings tr
      INNER JOIN shifts s ON s.id = tr.shift_id
      WHERE s.station_id = ?
        AND (
          s.shift_date ${cmp} ?
          OR (s.shift_date = ? AND ${SHIFT_ORDER} ${cmp} FIELD(?, 'MORNING', 'AFTERNOON', 'NIGHT'))
          OR (s.shift_date = ? AND s.shift_type = ? AND s.id ${cmp} ?)
        )
      ORDER BY s.shift_date ${sort}, ${SHIFT_ORDER} ${sort}, s.id ${sort}
    `,
    [
      shift.station_id,
      shift.shift_date,
      shift.shift_date,
      shift.shift_type,
      shift.shift_date,
      shift.shift_type,
      shift.id,
    ]
  );

  const map = new Map<number, { opening: number; dip: number }>();
  for (const r of rows) {
    if (!map.has(r.tank_id)) {
      map.set(r.tank_id, { opening: Number(r.opening_litres), dip: Number(r.dip_litres) });
    }
  }
  return map;
}

/* =========================
   TANK RECONCILIATION FOR A SHIFT
========================= */

export async function getShiftTanks(shiftId: number) {
  const shift = await getShift(shiftId);

  const [tanks] = await pool.query<RowDataPacket[]>(
    `SELECT t.id, t.name, t.tank_number, t.capacity_litres, t.low_level_pct, t.warning_level_pct,
            ft.code AS fuel_code, ft.name AS fuel_name
       FROM tanks t INNER JOIN fuel_types ft ON ft.id = t.fuel_type_id
      WHERE t.station_id = ? AND t.active = 1
      ORDER BY t.tank_number`,
    [shift.station_id]
  );

  const [received] = await pool.query<RowDataPacket[]>(
    `SELECT fri.tank_id, SUM(fri.litres) AS litres
       FROM fuel_receipt_items fri INNER JOIN fuel_receipts fr ON fr.id = fri.receipt_id
      WHERE fr.shift_id = ?
      GROUP BY fri.tank_id`,
    [shiftId]
  );

  // Sales leave a tank through the nozzles it feeds. Pump test litres went
  // back into the tank, so litres_sold (which excludes them) is what left.
  const [sold] = await pool.query<RowDataPacket[]>(
    `SELECT n.tank_id, SUM(pr.litres_sold) AS litres, COUNT(*) AS readings
       FROM pump_readings pr INNER JOIN nozzles n ON n.id = pr.nozzle_id
      WHERE pr.shift_id = ? AND n.tank_id IS NOT NULL
      GROUP BY n.tank_id`,
    [shiftId]
  );

  const [saved] = await pool.query<RowDataPacket[]>(
    "SELECT tank_id, opening_litres, dip_litres FROM tank_readings WHERE shift_id = ?",
    [shiftId]
  );

  const [counts] = await pool.query<RowDataPacket[]>(
    `SELECT
       (SELECT COUNT(*) FROM shift_assignments WHERE shift_id = ?) AS assigned,
       (SELECT COUNT(*) FROM pump_readings WHERE shift_id = ?) AS entered`,
    [shiftId, shiftId]
  );

  const previous = await neighbourDips(shift, "before");
  const receivedBy = new Map(received.map((r) => [r.tank_id as number, Number(r.litres)]));
  const soldBy = new Map(sold.map((r) => [r.tank_id as number, Number(r.litres)]));
  const savedBy = new Map(saved.map((r) => [r.tank_id as number, r]));

  return {
    shift: { id: shift.id, shiftDate: shift.shift_date, shiftType: shift.shift_type, status: shift.status },
    readingsComplete: Number(counts[0].entered) >= Number(counts[0].assigned),
    tanks: tanks.map((t) => {
      const id = t.id as number;
      const row = savedBy.get(id);
      const prev = previous.get(id);

      const opening = row ? Number(row.opening_litres) : prev ? prev.dip : null;
      const receivedLitres = round3(receivedBy.get(id) ?? 0);
      const soldLitres = round3(soldBy.get(id) ?? 0);
      const expected = opening === null ? null : round3(opening + receivedLitres - soldLitres);
      const dip = row ? Number(row.dip_litres) : null;

      return {
        tankId: id,
        name: (t.name as string) || `Tank ${t.tank_number}`,
        fuelCode: t.fuel_code as string,
        fuelName: t.fuel_name as string,
        capacityLitres: Number(t.capacity_litres),
        lowLevelPct: Number(t.low_level_pct),
        warningLevelPct: Number(t.warning_level_pct),
        previousDip: prev ? prev.dip : null,
        saved: Boolean(row),
        opening,
        received: receivedLitres,
        sold: soldLitres,
        expected,
        dip,
        // Negative = less in the tank than the books say (loss)
        variance: dip !== null && expected !== null ? round3(dip - expected) : null,
      };
    }),
  };
}

export async function saveTankDips(
  shiftId: number,
  dips: { tankId: number; opening: number; dip: number }[],
  user: { id: number; role: string }
) {
  const shift = await getShift(shiftId);
  requireOpen(shift);

  const current = await getShiftTanks(shiftId);
  const byTank = new Map(current.tanks.map((t) => [t.tankId, t]));
  const next = await neighbourDips(shift, "after");
  const canOverride = user.role === "ADMIN" || user.role === "MANAGER";

  for (const d of dips) {
    const tank = byTank.get(d.tankId);
    if (!tank) throw new HttpError("One of the tanks does not exist.");

    const opening = round3(d.opening);
    const dip = round3(d.dip);

    if (dip > tank.capacityLitres || opening > tank.capacityLitres) {
      throw new HttpError(
        `${tank.name}: ${Math.max(dip, opening)} L is more than the tank holds (${tank.capacityLitres} L).`
      );
    }

    if (tank.previousDip !== null && opening !== round3(tank.previousDip) && !canOverride) {
      throw new HttpError(
        `${tank.name}: the opening must be ${tank.previousDip} L, the dip at the end of the previous shift. Only a manager can change it.`
      );
    }

    const after = next.get(d.tankId);
    if (after && round3(after.opening) !== dip) {
      throw new HttpError(
        `${tank.name}: a later shift already starts from ${after.opening} L. Correct that shift first.`,
        409
      );
    }
  }

  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    for (const d of dips) {
      await conn.query(
        `INSERT INTO tank_readings
           (tank_id, shift_id, reading_date, opening_litres, closing_litres, dip_litres, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           opening_litres = VALUES(opening_litres),
           closing_litres = VALUES(closing_litres),
           dip_litres = VALUES(dip_litres),
           recorded_by = VALUES(recorded_by)`,
        [d.tankId, shiftId, shift.shift_date, round3(d.opening), round3(d.dip), round3(d.dip), user.id]
      );
    }

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  return getShiftTanks(shiftId);
}

/* =========================
   DELIVERIES
========================= */

export async function getDeliveries(shiftId: number) {
  await getShift(shiftId);

  const [receipts] = await pool.query<RowDataPacket[]>(
    `SELECT fr.id, fr.supplier_name, fr.receipt_number, fr.vehicle_number, fr.driver_name, fr.notes,
            fr.total_cost, DATE_FORMAT(fr.received_at, '%Y-%m-%dT%H:%i') AS received_at,
            u.full_name AS created_by_name
       FROM fuel_receipts fr LEFT JOIN users u ON u.id = fr.created_by
      WHERE fr.shift_id = ?
      ORDER BY fr.received_at, fr.id`,
    [shiftId]
  );

  const ids = receipts.map((r) => r.id as number);

  const [items] = ids.length
    ? await pool.query<RowDataPacket[]>(
        `SELECT fri.id, fri.receipt_id, fri.tank_id, t.name AS tank_name, ft.name AS fuel_name,
                fri.litres_ordered, fri.litres, fri.cost_per_litre, fri.total_cost
           FROM fuel_receipt_items fri
           INNER JOIN tanks t ON t.id = fri.tank_id
           INNER JOIN fuel_types ft ON ft.id = fri.fuel_type_id
          WHERE fri.receipt_id IN (?)
          ORDER BY fri.id`,
        [ids]
      )
    : [[] as RowDataPacket[]];

  return receipts.map((r) => ({
    id: Number(r.id),
    supplierName: r.supplier_name as string,
    waybillNumber: r.receipt_number as string,
    vehicleNumber: (r.vehicle_number as string | null) ?? "",
    driverName: (r.driver_name as string | null) ?? "",
    notes: (r.notes as string | null) ?? "",
    receivedAt: r.received_at as string,
    totalCost: Number(r.total_cost),
    recordedBy: (r.created_by_name as string | null) ?? null,
    items: items
      .filter((i) => i.receipt_id === r.id)
      .map((i) => {
        const ordered = i.litres_ordered === null ? null : Number(i.litres_ordered);
        const litres = Number(i.litres);
        return {
          tankId: i.tank_id as number,
          tankName: i.tank_name as string,
          fuelName: i.fuel_name as string,
          litresOrdered: ordered,
          litresReceived: litres,
          // Negative = the station got less than the waybill says
          shortage: ordered === null ? null : round3(litres - ordered),
          costPerLitre: Number(i.cost_per_litre),
          totalCost: Number(i.total_cost),
        };
      }),
  }));
}

export interface DeliveryInput {
  supplierName: string;
  waybillNumber: string;
  receivedAt: string;
  vehicleNumber: string;
  driverName: string;
  notes: string;
  items: { tankId: number; litresOrdered: number; litresReceived: number; costPerLitre: number }[];
}

export async function addDelivery(shiftId: number, input: DeliveryInput, userId: number) {
  const shift = await getShift(shiftId);
  requireOpen(shift);

  const tankIds = input.items.map((i) => i.tankId);
  if (new Set(tankIds).size !== tankIds.length) {
    throw new HttpError("Each tank can only appear once in a delivery.");
  }

  const [tanks] = await pool.query<RowDataPacket[]>(
    `SELECT id, name, fuel_type_id, capacity_litres FROM tanks
      WHERE id IN (?) AND station_id = ? AND active = 1`,
    [tankIds, shift.station_id]
  );

  if (tanks.length !== tankIds.length) {
    throw new HttpError("One of the tanks no longer exists. Reload the page and try again.");
  }

  const tankById = new Map(tanks.map((t) => [t.id as number, t]));

  for (const item of input.items) {
    const tank = tankById.get(item.tankId)!;
    if (item.litresReceived > Number(tank.capacity_litres)) {
      throw new HttpError(`${tank.name} only holds ${Number(tank.capacity_litres)} L.`);
    }
  }

  const totalCost = cents(input.items.reduce((s, i) => s + i.litresReceived * i.costPerLitre, 0));
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [result] = await conn.query<ResultSetHeader>(
      `INSERT INTO fuel_receipts
         (station_id, shift_id, supplier_name, receipt_number, received_at, total_cost,
          vehicle_number, driver_name, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        shift.station_id,
        shiftId,
        input.supplierName,
        input.waybillNumber,
        input.receivedAt.replace("T", " "),
        totalCost,
        input.vehicleNumber || null,
        input.driverName || null,
        input.notes || null,
        userId,
      ]
    );

    for (const item of input.items) {
      const tank = tankById.get(item.tankId)!;
      await conn.query(
        `INSERT INTO fuel_receipt_items
           (receipt_id, tank_id, fuel_type_id, litres_ordered, litres, cost_per_litre, total_cost)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          result.insertId,
          item.tankId,
          tank.fuel_type_id,
          round3(item.litresOrdered),
          round3(item.litresReceived),
          cents(item.costPerLitre),
          cents(item.litresReceived * item.costPerLitre),
        ]
      );
    }

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    if ((error as { code?: string }).code === "ER_DUP_ENTRY") {
      throw new HttpError(`Waybill ${input.waybillNumber} has already been recorded.`, 409);
    }
    throw error;
  } finally {
    conn.release();
  }

  return getDeliveries(shiftId);
}

export async function removeDelivery(shiftId: number, deliveryId: number) {
  const shift = await getShift(shiftId);
  requireOpen(shift);

  const [result] = await pool.query<ResultSetHeader>(
    "DELETE FROM fuel_receipts WHERE id = ? AND shift_id = ?",
    [deliveryId, shiftId]
  );

  if (result.affectedRows === 0) throw new HttpError("Delivery not found", 404);
  return getDeliveries(shiftId);
}

/* =========================
   LATEST LEVELS (dashboard)
========================= */

export async function getTankLevels(stationId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `
      SELECT t.id AS tank_id, tr.dip_litres,
             DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS shift_date, s.shift_type
      FROM tanks t
      INNER JOIN tank_readings tr ON tr.tank_id = t.id
      INNER JOIN shifts s ON s.id = tr.shift_id
      WHERE t.station_id = ? AND t.active = 1
      ORDER BY t.id, s.shift_date DESC, ${SHIFT_ORDER} DESC, s.id DESC
    `,
    [stationId]
  );

  const seen = new Set<number>();
  const levels: { tankId: number; litres: number; shiftDate: string; shiftType: string }[] = [];

  for (const r of rows) {
    if (seen.has(r.tank_id)) continue;
    seen.add(r.tank_id);
    levels.push({
      tankId: r.tank_id as number,
      litres: Number(r.dip_litres),
      shiftDate: r.shift_date as string,
      shiftType: r.shift_type as string,
    });
  }

  return levels;
}
