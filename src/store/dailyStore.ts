import { create } from "zustand";

import { getShiftReadings, getShifts, type ShiftReadings } from "../api";

export interface MeterReading {
  nozzle: string;
  attendant: string;
  opening: number;
  closing: number;
  /** Litres sold: meter movement minus pump test litres */
  litres: number;
  amount: number;
}

export interface DailyRecord {
  totalLitres: number;
  totalSales: number;

  /** Litres sold per fuel, keyed by fuel code (e.g. PMS, AGO) */
  litresByFuel: Record<string, number>;

  meterReadings: MeterReading[];
}

const emptyDaily: DailyRecord = {
  totalLitres: 0,
  totalSales: 0,
  litresByFuel: {},
  meterReadings: [],
};

/**
 * The readings of the shift being worked on. Payment Summary, Tank Management
 * and Shift Closing read from here. The readings themselves are saved in the
 * database by Daily Entry; this is the copy those pages work from.
 */
interface DailyStore {
  shiftId: number | null;
  daily: DailyRecord;

  setDaily: (data: DailyRecord) => void;

  /** Use the saved readings of a shift */
  applyShiftReadings: (data: ShiftReadings) => void;

  loadShift: (shiftId: number) => Promise<void>;

  /** On startup: pick up the most recent open shift, if there is one */
  loadLatestOpenShift: (stationId: number) => Promise<void>;

  getAttendantSales: (name: string) => number;

  resetDaily: () => void;
}

export const useDailyStore = create<DailyStore>((set, get) => ({
  shiftId: null,
  daily: emptyDaily,

  setDaily: (data) => set({ daily: data }),

  applyShiftReadings: (data) => {
    const saved = data.nozzles.filter((n) => n.saved);
    const litresByFuel: Record<string, number> = {};

    const meterReadings = saved.map((n) => {
      const litres = n.litresSold ?? 0;
      litresByFuel[n.fuelCode] = (litresByFuel[n.fuelCode] ?? 0) + litres;

      return {
        nozzle: n.nozzleName,
        attendant: n.attendantName,
        opening: n.opening ?? 0,
        closing: n.closing ?? 0,
        litres,
        amount: n.salesAmount ?? 0,
      };
    });

    set({
      shiftId: data.shift.id,
      daily: {
        litresByFuel,
        totalLitres: meterReadings.reduce((sum, r) => sum + r.litres, 0),
        totalSales: meterReadings.reduce((sum, r) => sum + r.amount, 0),
        meterReadings,
      },
    });
  },

  loadShift: async (shiftId) => {
    get().applyShiftReadings(await getShiftReadings(shiftId));
  },

  loadLatestOpenShift: async (stationId) => {
    try {
      const shifts = await getShifts(stationId);
      const open = shifts.find((s) => s.status === "OPEN");

      if (open) {
        await get().loadShift(open.id);
      }
    } catch {
      // Pages still work; they just start empty
    }
  },

  getAttendantSales: (name) =>
    get()
      .daily.meterReadings.filter((r) => r.attendant === name)
      .reduce((sum, r) => sum + r.amount, 0),

  resetDaily: () => set({ daily: emptyDaily, shiftId: null }),
}));
