import GlassPanel from "./GlassPanel";
import type { ConfigTank } from "../../api";
import {
  tankStatus,
  tankStatusBar,
  tankStatusText,
} from "../../utils/stationConfig";

export interface TankWithLevel extends ConfigTank {
  /** null until someone records a dip or reconciles the tank */
  currentLitres: number | null;
  /** When the level was measured */
  dippedAt?: string;
}

interface TankStatusPanelProps {
  tanks: TankWithLevel[];
}

export default function TankStatusPanel({ tanks }: TankStatusPanelProps) {
  return (
    <GlassPanel className="p-5">

      <h3 className="text-sm font-semibold text-text-primary">
        Tank Status
      </h3>

      <div className="mt-5 flex flex-col gap-6">

        {tanks.map((tank) => {
          const known = tank.currentLitres !== null;
          const litres = tank.currentLitres ?? 0;

          const percentage = Math.max(
            0,
            Math.min(100, Math.round((litres / tank.capacityLitres) * 100))
          );

          const status = tankStatus(litres, tank);

          return (
            <div key={tank.id}>

              <div className="flex items-center justify-between">
                <div>
                  <p className="font-semibold text-text-primary">{tank.name}</p>
                  <p className="text-xs text-text-secondary">
                    {known ? litres.toLocaleString() : "—"} /{" "}
                    {tank.capacityLitres.toLocaleString()} L
                  </p>
                </div>

                {known ? (
                  <span className={`text-xs font-bold ${tankStatusText[status]}`}>
                    {status}
                  </span>
                ) : (
                  <span className="text-xs text-text-secondary">No reading yet</span>
                )}
              </div>

              <div className="mt-3 h-3 overflow-hidden rounded-full bg-bg">
                {known && (
                  <div
                    className={`h-full rounded-full ${tankStatusBar[status]}`}
                    style={{ width: `${percentage}%` }}
                  />
                )}
              </div>

              <p className="mt-2 text-xs text-text-secondary">
                {known
                  ? `${percentage}% full${tank.dippedAt ? ` · dipped ${tank.dippedAt}` : ""}`
                  : "Record a dip in Tank Management to see the level"}
              </p>

            </div>
          );
        })}

      </div>

    </GlassPanel>
  );
}
