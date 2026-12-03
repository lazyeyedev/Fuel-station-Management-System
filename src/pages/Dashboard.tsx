import { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Clock,
  Users,
  Fuel,
  Banknote,
  Droplets,
} from "lucide-react";

import {
  getDailySales,
  getShifts,
  getTankLevels,
  type DailySales,
  type Shift,
  type TankLevel,
} from "../api";
import { useStationStore } from "../store/stationStore";
import { useConfigStore } from "../store/configStore";
import { formatMoney, formatNumber } from "../utils/stationConfig";
import { localDateString, formatShiftDate, shiftTypeLabel } from "../utils/dates";

import StatCard from "../components/dashboard/StatCard";
import TankStatusPanel from "../components/dashboard/TankStatusPanel";

const shiftLabel: Record<Shift["shift_type"], string> = {
  MORNING: "Morning",
  AFTERNOON: "Afternoon",
  NIGHT: "Night",
};

export default function Dashboard() {
  const config = useConfigStore((s) => s.config)!;
  const attendants = useStationStore((s) => s.attendants);
  const [levels, setLevels] = useState<TankLevel[]>([]);

  const station = config.station!;
  const nozzleCount = config.pumps.reduce((n, p) => n + p.nozzles.length, 0);

  const [latestShift, setLatestShift] = useState<Shift | null>(null);
  const [shiftLoaded, setShiftLoaded] = useState(false);
  const [sales, setSales] = useState<DailySales | null>(null);

  useEffect(() => {
    getDailySales(station.id, localDateString())
      .then(setSales)
      .catch(() => {
        // Shown as zero
      });

    getTankLevels(station.id)
      .then(setLevels)
      .catch(() => {
        // Tanks show "no reading yet"
      });
  }, [station.id]);

  const fuelLitres = (code: string) =>
    sales?.byFuel.find((f) => f.code === code)?.litres ?? 0;

  useEffect(() => {
    let cancelled = false;

    getShifts(station.id)
      .then((shifts) => {
        if (!cancelled) setLatestShift(shifts[0] ?? null);
      })
      .catch(() => {
        // The dashboard still works without it
      })
      .finally(() => {
        if (!cancelled) setShiftLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [station.id]);

  const tanks = useMemo(
    () =>
      config.tanks.map((t) => {
        const level = levels.find((l) => l.tankId === t.id);
        return {
          ...t,
          currentLitres: level ? level.litres : null,
          dippedAt: level
            ? `${formatShiftDate(level.shiftDate)}, ${shiftTypeLabel[level.shiftType].toLowerCase()} shift`
            : undefined,
        };
      }),
    [config.tanks, levels]
  );

  const shiftText = !shiftLoaded
    ? "..."
    : latestShift
      ? `${shiftLabel[latestShift.shift_type]} (${latestShift.status.toLowerCase()})`
      : "No shift yet";

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-white/10 bg-surface p-4 sm:p-6">
        {station.brandName && (
          <p className="text-sm font-semibold uppercase tracking-wide text-green-400">
            {station.brandName}
          </p>
        )}

        <h1 className="text-2xl font-bold sm:text-3xl text-white">{station.name}</h1>

        <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
          <div className="flex items-center gap-3">
            <Calendar className="text-green-400" />
            <div>
              <p className="text-xs text-gray-400">Date</p>
              <h3 className="text-white">{new Date().toLocaleDateString()}</h3>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Clock className="text-green-400" />
            <div>
              <p className="text-xs text-gray-400">Latest shift</p>
              <h3 className="text-white">{shiftText}</h3>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Users className="text-green-400" />
            <div>
              <p className="text-xs text-gray-400">Attendants</p>
              <h3 className="text-white">{attendants.length}</h3>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Fuel className="text-green-400" />
            <div>
              <p className="text-xs text-gray-400">Active Nozzles</p>
              <h3 className="text-white">{nozzleCount}</h3>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard
          icon={Banknote}
          data={{
            id: "sales",
            label: "Today's Sales",
            value: formatMoney(sales?.totalSales ?? 0),
            delta: "",
            trend: "up",
          }}
        />

        <StatCard
          icon={Droplets}
          data={{
            id: "litres",
            label: "Today's Litres",
            value: formatNumber(sales?.totalLitres ?? 0),
            unit: "L",
            delta: "",
            trend: "up",
          }}
        />

        {config.fuelTypes.map((fuel) => (
          <StatCard
            key={fuel.code}
            icon={Fuel}
            data={{
              id: fuel.code,
              label: `${fuel.name} Sold`,
              value: formatNumber(fuelLitres(fuel.code)),
              unit: "L",
              delta: "",
              trend: "up",
            }}
          />
        ))}
      </div>

      <TankStatusPanel tanks={tanks} />
    </div>
  );
}
