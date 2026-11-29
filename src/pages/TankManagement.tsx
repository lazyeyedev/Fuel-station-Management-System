import { useMemo, useState } from "react";

import { useDailyStore } from "../store/dailyStore";
import { useTankStore } from "../store/tankStore";
import { useConfigStore } from "../store/configStore";
import {
  formatNumber,
  tankStatus,
  tankStatusText,
} from "../utils/stationConfig";

interface TankInput {
  opening: string;
  receipt: string;
  dip: string;
}

const emptyInput: TankInput = { opening: "", receipt: "", dip: "" };

export default function TankManagement() {
  const config = useConfigStore((s) => s.config)!;
  const daily = useDailyStore((s) => s.daily);
  const setLevel = useTankStore((s) => s.setLevel);

  const [inputs, setInputs] = useState<Record<number, TankInput>>({});

  function update(tankId: number, field: keyof TankInput, value: string) {
    setInputs((current) => ({
      ...current,
      [tankId]: { ...(current[tankId] ?? emptyInput), [field]: value },
    }));
  }

  // Litres sold from each tank: every nozzle's sales go to the tank that feeds it
  const salesByTank = useMemo(() => {
    const tankOfNozzle = new Map(
      config.pumps.flatMap((p) => p.nozzles.map((n) => [n.name, n.tankId] as const))
    );

    const totals: Record<number, number> = {};

    daily.meterReadings.forEach((r) => {
      const tankId = tankOfNozzle.get(r.nozzle);
      if (tankId) totals[tankId] = (totals[tankId] ?? 0) + r.litres;
    });

    return totals;
  }, [config.pumps, daily.meterReadings]);

  const rows = useMemo(
    () =>
      config.tanks.map((tank) => {
        const input = inputs[tank.id] ?? emptyInput;

        const opening = Number(input.opening || 0);
        const receipt = Number(input.receipt || 0);
        const sales = salesByTank[tank.id] ?? 0;
        const expected = opening + receipt - sales;

        const dip = input.dip.trim() ? Number(input.dip) : null;
        const variance = dip === null ? null : dip - expected;

        // What is actually in the tank: the dip when measured, otherwise the book figure
        const closing = dip ?? expected;

        return {
          tank,
          input,
          sales,
          expected,
          variance,
          closing,
          status: tankStatus(closing, tank),
        };
      }),
    [config.tanks, inputs, salesByTank]
  );

  function saveTankRecord() {
    const filled = rows.filter((r) => Number(r.input.opening || 0) > 0);

    if (filled.length === 0) {
      alert("Enter at least one tank's opening litres.");
      return;
    }

    filled.forEach((r) => setLevel(r.tank.id, r.closing));

    alert("Tank Record Saved Successfully");
  }

  const inputClass = "w-24 rounded bg-[#0E1116] p-2 text-white";

  return (
    <div className="space-y-6">

      <div>
        <h1 className="text-3xl font-bold text-white">Tank Management</h1>
        <p className="text-gray-400">Daily Tank Reconciliation</p>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-[#171C22] p-6">

        <table className="w-full">

          <thead>
            <tr className="border-b border-gray-700 text-gray-400">
              <th className="py-3 text-left">Tank</th>
              <th>Capacity</th>
              <th>Opening</th>
              <th>Receipt</th>
              <th>Pump Sales</th>
              <th>Expected</th>
              <th>Dip</th>
              <th>Variance</th>
              <th>Status</th>
            </tr>
          </thead>

          <tbody>

            {rows.map(({ tank, input, sales, expected, variance, status }) => (

              <tr key={tank.id} className="border-b border-gray-800">

                <td className="py-4 text-white">{tank.name}</td>

                <td className="font-semibold text-cyan-400">
                  {formatNumber(tank.capacityLitres)}
                </td>

                <td>
                  <input
                    type="number"
                    aria-label={`${tank.name} opening`}
                    value={input.opening}
                    onChange={(e) => update(tank.id, "opening", e.target.value)}
                    className={inputClass}
                  />
                </td>

                <td>
                  <input
                    type="number"
                    aria-label={`${tank.name} receipt`}
                    value={input.receipt}
                    onChange={(e) => update(tank.id, "receipt", e.target.value)}
                    className={inputClass}
                  />
                </td>

                <td className="font-bold text-blue-400">{formatNumber(sales)}</td>

                <td className="font-bold text-yellow-400">{formatNumber(expected)}</td>

                <td>
                  <input
                    type="number"
                    aria-label={`${tank.name} dip`}
                    value={input.dip}
                    onChange={(e) => update(tank.id, "dip", e.target.value)}
                    className={inputClass}
                  />
                </td>

                <td
                  className={`font-bold ${
                    variance === null
                      ? "text-gray-500"
                      : variance === 0
                        ? "text-green-400"
                        : variance > 0
                          ? "text-yellow-400"
                          : "text-red-500"
                  }`}
                >
                  {variance === null ? "—" : formatNumber(variance)}
                </td>

                <td className={`font-bold ${tankStatusText[status]}`}>{status}</td>

              </tr>

            ))}

          </tbody>

        </table>

      </div>

      <div className="flex justify-end">
        <button
          onClick={saveTankRecord}
          className="rounded-xl bg-green-600 px-8 py-3 font-semibold text-white hover:bg-green-500"
        >
          Save Tank Record
        </button>
      </div>

    </div>
  );
}
