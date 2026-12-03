import { create } from "zustand";

import {
  getStationConfig,
  saveStationConfig,
  type StationConfig,
  type StationConfigPayload,
} from "../api";

interface ConfigStore {
  config: StationConfig | null;
  status: "idle" | "loading" | "ready" | "error";
  error: string;
  saving: boolean;

  load: () => Promise<void>;

  /** Returns true when the server accepted the configuration. */
  save: (payload: StationConfigPayload) => Promise<boolean>;
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

let loadInFlight: Promise<void> | null = null;

export const useConfigStore = create<ConfigStore>((set) => ({
  config: null,
  status: "idle",
  error: "",
  saving: false,

  load: () => {
    // Two callers at once share one request
    if (loadInFlight) return loadInFlight;
    set({ status: "loading", error: "" });

    loadInFlight = (async () => {
      try {
        const config = await getStationConfig();
        set({ config, status: "ready" });
      } catch (err) {
        set({
          status: "error",
          error: messageOf(err, "Could not load the station setup"),
        });
      } finally {
        loadInFlight = null;
      }
    })();
    return loadInFlight;
  },

  save: async (payload) => {
    set({ saving: true, error: "" });

    try {
      const config = await saveStationConfig(payload);
      set({ config, saving: false, status: "ready" });
      return true;
    } catch (err) {
      set({
        saving: false,
        error: messageOf(err, "Could not save the station setup"),
      });
      return false;
    }
  },
}));

/** The station's id. Only call this inside the app shell, where setup is complete. */
export function currentStationId(): number {
  return useConfigStore.getState().config?.station?.id ?? 1;
}
