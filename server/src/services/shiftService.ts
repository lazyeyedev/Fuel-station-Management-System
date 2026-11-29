import type { RowDataPacket } from "mysql2/promise";

import pool from "../config/database";
import { HttpError } from "../utils/httpError";

export async function getShifts(stationId?: number) {
  let query = `
    SELECT
      s.id,
      s.station_id,
      st.name AS station_name,
      st.code AS station_code,
      DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS shift_date,
      s.shift_type,
      s.manager_id,
      s.status,
      s.opened_at,
      s.closed_at,
      s.created_at
    FROM shifts s
    INNER JOIN stations st ON st.id = s.station_id
  `;

  const params: number[] = [];

  if (stationId) {
    query += ` WHERE s.station_id = ?`;
    params.push(stationId);
  }

  query += ` ORDER BY s.shift_date DESC, FIELD(s.shift_type, 'MORNING', 'AFTERNOON', 'NIGHT') DESC, s.id DESC`;

  const [rows] = await pool.query(query, params);

  return rows;
}

export async function getShiftById(id: number) {
  const [rows] = await pool.query(
    `
      SELECT
        s.id,
        s.station_id,
        st.name AS station_name,
        st.code AS station_code,
        DATE_FORMAT(s.shift_date, '%Y-%m-%d') AS shift_date,
        s.shift_type,
        s.manager_id,
        s.status,
        s.opened_at,
        s.closed_at,
        s.created_at
      FROM shifts s
      INNER JOIN stations st ON st.id = s.station_id
      WHERE s.id = ?
    `,
    [id]
  );

  return rows;
}

export async function getShiftAssignments(shiftId: number) {
  const [rows] = await pool.query(
    `
      SELECT
        sa.id,
        sa.shift_id,
        sa.nozzle_id,
        sa.attendant_id,
        sa.assigned_at,

        a.employee_number,
        a.full_name AS attendant_name,

        n.pump_id,
        n.nozzle_number,
        n.name AS nozzle_name,
        n.fuel_type_id,

        ft.code AS fuel_type_code,
        ft.name AS fuel_type_name,

        p.pump_number,
        p.name AS pump_name

      FROM shift_assignments sa

      INNER JOIN attendants a
        ON a.id = sa.attendant_id

      INNER JOIN nozzles n
        ON n.id = sa.nozzle_id

      INNER JOIN pumps p
        ON p.id = n.pump_id

      LEFT JOIN fuel_types ft
        ON ft.id = n.fuel_type_id

      WHERE sa.shift_id = ?

      ORDER BY p.pump_number, n.nozzle_number
    `,
    [shiftId]
  );

  return rows;
}

export async function getShiftOptions(stationId: number) {
  const [nozzles] = await pool.query(
    `
      SELECT
        n.id,
        n.pump_id,
        n.fuel_type_id,
        n.nozzle_number,
        n.name AS nozzle_name,
        p.pump_number,
        p.name AS pump_name,
        ft.code AS fuel_type_code,
        ft.name AS fuel_type_name
      FROM nozzles n
      INNER JOIN pumps p
        ON p.id = n.pump_id
      INNER JOIN fuel_types ft
        ON ft.id = n.fuel_type_id
      WHERE p.station_id = ?
        AND p.active = 1
        AND n.active = 1
        AND ft.active = 1
      ORDER BY p.pump_number, n.nozzle_number
    `,
    [stationId]
  );

  const [attendants] = await pool.query(
    `
      SELECT
        id,
        employee_number,
        full_name,
        phone
      FROM attendants
      WHERE station_id = ?
        AND active = 1
      ORDER BY full_name
    `,
    [stationId]
  );

  return {
    nozzles,
    attendants,
  };
}

interface CreateShiftData {
  stationId: number;
  shiftDate: string;
  shiftType: "MORNING" | "AFTERNOON" | "NIGHT";
  managerId?: number | null;
  assignments: {
    nozzleId: number;
    attendantId: number;
  }[];
}

export async function createShift(data: CreateShiftData) {
  if (data.assignments.length === 0) {
    throw new HttpError("Assign at least one nozzle to an attendant.");
  }

  const nozzleIds = data.assignments.map((a) => a.nozzleId);

  if (new Set(nozzleIds).size !== nozzleIds.length) {
    throw new HttpError("A nozzle can only be assigned once per shift.");
  }

  const [nozzles] = await pool.query<RowDataPacket[]>(
    `SELECT n.id FROM nozzles n INNER JOIN pumps p ON p.id = n.pump_id
      WHERE n.id IN (?) AND p.station_id = ? AND n.active = 1 AND p.active = 1`,
    [nozzleIds, data.stationId]
  );

  if (nozzles.length !== nozzleIds.length) {
    throw new HttpError("One of the nozzles no longer exists. Reload the page and try again.");
  }

  const attendantIds = [...new Set(data.assignments.map((a) => a.attendantId))];

  const [attendants] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM attendants WHERE id IN (?) AND station_id = ? AND active = 1",
    [attendantIds, data.stationId]
  );

  if (attendants.length !== attendantIds.length) {
    throw new HttpError("One of the attendants has been removed. Reload the page and try again.");
  }

  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // One shift of each type per day. Locking the station row makes two
    // simultaneous requests wait for each other instead of both getting in.
    await connection.query("SELECT id FROM stations WHERE id = ? FOR UPDATE", [
      data.stationId,
    ]);

    const [existing] = await connection.query<RowDataPacket[]>(
      "SELECT id FROM shifts WHERE station_id = ? AND shift_date = ? AND shift_type = ?",
      [data.stationId, data.shiftDate, data.shiftType]
    );

    if (existing.length > 0) {
      throw new HttpError(
        `There is already a ${data.shiftType.toLowerCase()} shift on ${data.shiftDate}.`,
        409
      );
    }

    const [shiftResult] = await connection.query(
      `
        INSERT INTO shifts (
          station_id,
          shift_date,
          shift_type,
          manager_id,
          status
        )
        VALUES (?, ?, ?, ?, 'OPEN')
      `,
      [
        data.stationId,
        data.shiftDate,
        data.shiftType,
        data.managerId ?? null,
      ]
    );

    const shiftId = (shiftResult as { insertId: number }).insertId;

    for (const assignment of data.assignments) {
      await connection.query(
        `
          INSERT INTO shift_assignments (
            shift_id,
            nozzle_id,
            attendant_id
          )
          VALUES (?, ?, ?)
        `,
        [
          shiftId,
          assignment.nozzleId,
          assignment.attendantId,
        ]
      );
    }

    await connection.commit();

    return shiftId;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}