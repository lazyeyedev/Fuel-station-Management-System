import type {
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from "mysql2/promise";

import pool from "../config/database";

/* =========================
   TYPES
========================= */

export interface ConfigPayload {
  station: {
    name: string;
    brandName: string | null;
    code: string | null;
    location: string | null;
    phone: string | null;
    currency: string;
  };
  fuelTypes: { code: string; name: string; price: number }[];
  tanks: {
    number: number;
    name: string;
    fuelCode: string;
    capacityLitres: number;
    lowLevelPct: number;
    warningLevelPct: number;
  }[];
  pumps: {
    number: number;
    name: string;
    nozzles: {
      number: number;
      name: string;
      fuelCode: string;
      tankNumber: number;
    }[];
  }[];
}

/* =========================
   READ
========================= */

export async function getConfig() {
  const [stations] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM stations ORDER BY id LIMIT 1"
  );

  if (stations.length === 0) {
    return {
      setupComplete: false,
      station: null,
      fuelTypes: [],
      tanks: [],
      pumps: [],
    };
  }

  const s = stations[0];
  const stationId = s.id as number;

  const [fuels] = await pool.query<RowDataPacket[]>(
    `
      SELECT
        ft.id,
        ft.code,
        ft.name,
        (
          SELECT fp.price_per_litre
          FROM fuel_prices fp
          WHERE fp.station_id = ?
            AND fp.fuel_type_id = ft.id
            AND fp.effective_to IS NULL
          ORDER BY fp.effective_from DESC
          LIMIT 1
        ) AS price
      FROM fuel_types ft
      WHERE ft.active = 1
      ORDER BY ft.id
    `,
    [stationId]
  );

  const [tanks] = await pool.query<RowDataPacket[]>(
    `
      SELECT t.id, t.tank_number, t.name, t.capacity_litres,
             t.low_level_pct, t.warning_level_pct,
             t.fuel_type_id, ft.code AS fuel_code
      FROM tanks t
      INNER JOIN fuel_types ft ON ft.id = t.fuel_type_id
      WHERE t.station_id = ? AND t.active = 1
      ORDER BY t.tank_number
    `,
    [stationId]
  );

  const [pumps] = await pool.query<RowDataPacket[]>(
    `
      SELECT id, pump_number, name
      FROM pumps
      WHERE station_id = ? AND active = 1
      ORDER BY pump_number
    `,
    [stationId]
  );

  const [nozzles] = await pool.query<RowDataPacket[]>(
    `
      SELECT n.id, n.pump_id, n.nozzle_number, n.name,
             n.fuel_type_id, ft.code AS fuel_code,
             n.tank_id, t.tank_number
      FROM nozzles n
      INNER JOIN pumps p ON p.id = n.pump_id
      INNER JOIN fuel_types ft ON ft.id = n.fuel_type_id
      LEFT JOIN tanks t ON t.id = n.tank_id AND t.active = 1
      WHERE p.station_id = ? AND p.active = 1 AND n.active = 1
      ORDER BY p.pump_number, n.nozzle_number
    `,
    [stationId]
  );

  const pumpList = pumps.map((p) => ({
    id: p.id as number,
    number: p.pump_number as number,
    name: (p.name as string) || `Pump ${p.pump_number}`,
    nozzles: nozzles
      .filter((n) => n.pump_id === p.id)
      .map((n) => ({
        id: n.id as number,
        number: n.nozzle_number as number,
        name: n.name as string,
        fuelTypeId: n.fuel_type_id as number,
        fuelCode: n.fuel_code as string,
        tankId: (n.tank_id as number | null) ?? null,
        tankNumber: (n.tank_number as number | null) ?? null,
      })),
  }));

  const tankList = tanks.map((t) => ({
    id: t.id as number,
    number: t.tank_number as number,
    name: (t.name as string) || `Tank ${t.tank_number}`,
    fuelTypeId: t.fuel_type_id as number,
    fuelCode: t.fuel_code as string,
    capacityLitres: Number(t.capacity_litres),
    lowLevelPct: Number(t.low_level_pct),
    warningLevelPct: Number(t.warning_level_pct),
  }));

  const fuelList = fuels.map((f) => ({
    id: f.id as number,
    code: f.code as string,
    name: f.name as string,
    price: f.price === null ? 0 : Number(f.price),
  }));

  const allNozzles = pumpList.flatMap((p) => p.nozzles);

  // Setup is complete when there is something to sell, somewhere to store it,
  // and every nozzle is tied to the tank that feeds it.
  const setupComplete =
    fuelList.length > 0 &&
    tankList.length > 0 &&
    allNozzles.length > 0 &&
    allNozzles.every((n) => n.tankId !== null);

  return {
    setupComplete,
    station: {
      id: stationId,
      name: s.name as string,
      brandName: (s.brand_name as string | null) ?? null,
      code: s.code as string,
      location: (s.location as string | null) ?? null,
      phone: (s.phone as string | null) ?? null,
      currency: s.currency as string,
    },
    fuelTypes: fuelList,
    tanks: tankList,
    pumps: pumpList,
  };
}

/* =========================
   WRITE
========================= */

function defaultStationCode(name: string): string {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  return `${letters || "STATION"}-001`;
}

async function idMap(
  conn: PoolConnection,
  sql: string,
  params: unknown[],
  keyColumn: string
): Promise<Map<string | number, number>> {
  const [rows] = await conn.query<RowDataPacket[]>(sql, params);
  return new Map(rows.map((r) => [r[keyColumn], r.id as number]));
}

/**
 * Saves the whole configuration in one transaction.
 *
 * Rows are matched by their natural numbers (pump number, nozzle number, tank
 * number, fuel code) and updated in place, so database ids, and every reading
 * and sale that points at them, survive an edit. Anything left out of the
 * payload is switched off, never deleted.
 */
export async function saveConfig(payload: ConfigPayload) {
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    /* ----- station ----- */
    const [existing] = await conn.query<RowDataPacket[]>(
      "SELECT id FROM stations ORDER BY id LIMIT 1 FOR UPDATE"
    );

    const st = payload.station;
    let stationId: number;

    if (existing.length > 0) {
      stationId = existing[0].id as number;

      await conn.query(
        `UPDATE stations
            SET name = ?, brand_name = ?, location = ?, phone = ?,
                currency = ?, active = 1
          WHERE id = ?`,
        [st.name, st.brandName, st.location, st.phone, st.currency, stationId]
      );

      if (st.code) {
        await conn.query("UPDATE stations SET code = ? WHERE id = ?", [
          st.code,
          stationId,
        ]);
      }
    } else {
      const [result] = await conn.query<ResultSetHeader>(
        `INSERT INTO stations (name, brand_name, code, location, phone, currency)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          st.name,
          st.brandName,
          st.code || defaultStationCode(st.name),
          st.location,
          st.phone,
          st.currency,
        ]
      );

      stationId = result.insertId;
    }

    /* ----- fuel types ----- */
    for (const fuel of payload.fuelTypes) {
      await conn.query(
        `INSERT INTO fuel_types (code, name, active) VALUES (?, ?, 1)
         ON DUPLICATE KEY UPDATE name = VALUES(name), active = 1`,
        [fuel.code, fuel.name]
      );
    }

    await conn.query("UPDATE fuel_types SET active = 0 WHERE code NOT IN (?)", [
      payload.fuelTypes.map((f) => f.code),
    ]);

    const fuelIds = await idMap(
      conn,
      "SELECT id, code FROM fuel_types WHERE code IN (?)",
      [payload.fuelTypes.map((f) => f.code)],
      "code"
    );

    /* ----- tanks ----- */
    for (const tank of payload.tanks) {
      await conn.query(
        `INSERT INTO tanks
           (station_id, tank_number, name, fuel_type_id, capacity_litres,
            low_level_pct, warning_level_pct, active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE
           name = VALUES(name),
           fuel_type_id = VALUES(fuel_type_id),
           capacity_litres = VALUES(capacity_litres),
           low_level_pct = VALUES(low_level_pct),
           warning_level_pct = VALUES(warning_level_pct),
           active = 1`,
        [
          stationId,
          tank.number,
          tank.name,
          fuelIds.get(tank.fuelCode),
          tank.capacityLitres,
          tank.lowLevelPct,
          tank.warningLevelPct,
        ]
      );
    }

    await conn.query(
      "UPDATE tanks SET active = 0 WHERE station_id = ? AND tank_number NOT IN (?)",
      [stationId, payload.tanks.map((t) => t.number)]
    );

    const tankIds = await idMap(
      conn,
      "SELECT id, tank_number FROM tanks WHERE station_id = ? AND active = 1",
      [stationId],
      "tank_number"
    );

    /* ----- pumps and nozzles ----- */
    for (const pump of payload.pumps) {
      await conn.query(
        `INSERT INTO pumps (station_id, pump_number, name, active)
         VALUES (?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE name = VALUES(name), active = 1`,
        [stationId, pump.number, pump.name]
      );
    }

    await conn.query(
      "UPDATE pumps SET active = 0 WHERE station_id = ? AND pump_number NOT IN (?)",
      [stationId, payload.pumps.map((p) => p.number)]
    );

    const pumpIds = await idMap(
      conn,
      "SELECT id, pump_number FROM pumps WHERE station_id = ? AND active = 1",
      [stationId],
      "pump_number"
    );

    for (const pump of payload.pumps) {
      const pumpId = pumpIds.get(pump.number);

      for (const nozzle of pump.nozzles) {
        await conn.query(
          `INSERT INTO nozzles
             (pump_id, fuel_type_id, nozzle_number, name, tank_id, active)
           VALUES (?, ?, ?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE
             fuel_type_id = VALUES(fuel_type_id),
             name = VALUES(name),
             tank_id = VALUES(tank_id),
             active = 1`,
          [
            pumpId,
            fuelIds.get(nozzle.fuelCode),
            nozzle.number,
            nozzle.name,
            tankIds.get(nozzle.tankNumber),
          ]
        );
      }

      await conn.query(
        "UPDATE nozzles SET active = 0 WHERE pump_id = ? AND nozzle_number NOT IN (?)",
        [pumpId, pump.nozzles.map((n) => n.number)]
      );
    }

    // Nozzles on pumps that were removed go off with them
    await conn.query(
      `UPDATE nozzles n
         INNER JOIN pumps p ON p.id = n.pump_id
          SET n.active = 0
        WHERE p.station_id = ? AND p.active = 0`,
      [stationId]
    );

    /* ----- prices (history is kept) ----- */
    for (const fuel of payload.fuelTypes) {
      const fuelTypeId = fuelIds.get(fuel.code);

      const [current] = await conn.query<RowDataPacket[]>(
        `SELECT price_per_litre FROM fuel_prices
          WHERE station_id = ? AND fuel_type_id = ? AND effective_to IS NULL
          ORDER BY effective_from DESC LIMIT 1 FOR UPDATE`,
        [stationId, fuelTypeId]
      );

      if (
        current.length > 0 &&
        Number(current[0].price_per_litre) === fuel.price
      ) {
        continue;
      }

      await conn.query(
        `UPDATE fuel_prices SET effective_to = NOW()
          WHERE station_id = ? AND fuel_type_id = ? AND effective_to IS NULL`,
        [stationId, fuelTypeId]
      );

      await conn.query(
        `INSERT INTO fuel_prices
           (station_id, fuel_type_id, price_per_litre, effective_from)
         VALUES (?, ?, ?, NOW())`,
        [stationId, fuelTypeId, fuel.price]
      );
    }

    /* ----- the admin who was created before the station existed ----- */
    await conn.query("UPDATE users SET station_id = ? WHERE station_id IS NULL", [
      stationId,
    ]);

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  return getConfig();
}
