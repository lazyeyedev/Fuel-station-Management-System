import { create } from "zustand";

/**
 * Last known litres in each tank, keyed by tank id. The tanks themselves
 * (names, sizes, alert levels) come from the station configuration.
 * Still kept in memory: saving tank readings to the database is a later phase.
 */
interface TankStore {
  levels: Record<number, number>;

  setLevel: (tankId: number, litres: number) => void;

  resetLevels: () => void;
}

export const useTankStore = create<TankStore>((set) => ({
  levels: {},

  setLevel: (tankId, litres) =>
    set((state) => ({
      levels: { ...state.levels, [tankId]: litres },
    })),

  resetLevels: () => set({ levels: {} }),
}));
