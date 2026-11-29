import { useStationStore } from "../store/stationStore";
import { useDailyStore } from "../store/dailyStore";
import { useTankStore } from "../store/tankStore";
import { useConfigStore } from "../store/configStore";

/**
 * Fills the in-memory stores with a believable day for whatever station is
 * configured. Testing only: nothing here is written to the database.
 */
export function loadDemoData() {
  const config = useConfigStore.getState().config;
  if (!config) return;

  const station = useStationStore.getState();
  const names = station.attendants.map((a) => a.name);
  const nozzles = config.pumps.flatMap((p) => p.nozzles);

  const priceOf = (code: string) =>
    config.fuelTypes.find((f) => f.code === code)?.price || 0;

  station.saveAssignments(
    nozzles.map((n, i) => ({
      nozzle: n.name,
      attendant: names.length ? names[i % names.length] : "",
    }))
  );

  const litresByFuel: Record<string, number> = {};

  const meterReadings = nozzles.map((n, i) => {
    const opening = 80000 + i * 7000;
    const litres = 200 + ((i * 37) % 160);

    litresByFuel[n.fuelCode] = (litresByFuel[n.fuelCode] ?? 0) + litres;

    return {
      nozzle: n.name,
      attendant: names.length ? names[i % names.length] : "",
      opening,
      closing: opening + litres,
      litres,
      amount: litres * priceOf(n.fuelCode),
    };
  });

  useDailyStore.getState().setDaily({
    litresByFuel,
    totalLitres: meterReadings.reduce((sum, r) => sum + r.litres, 0),
    totalSales: meterReadings.reduce((sum, r) => sum + r.amount, 0),
    meterReadings,
  });

  const fills = [0.7, 0.47, 0.39, 0.82, 0.18];
  const tanks = useTankStore.getState();

  config.tanks.forEach((t, i) =>
    tanks.setLevel(t.id, Math.round(t.capacityLitres * fills[i % fills.length]))
  );
}
