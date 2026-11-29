import { Link } from "react-router-dom";

import type { ShiftReadingNozzle } from "../../api";
import { formatMoney } from "../../utils/stationConfig";

interface Props {
  nozzles: ShiftReadingNozzle[];
}

/** The prices this shift is being sold at. Changed in Settings, not here. */
export default function FuelPriceCard({ nozzles }: Props) {
  const prices = new Map<string, { fuel: string; price: number | null; saved: boolean }>();

  nozzles.forEach((n) => {
    const key = `${n.fuelCode}|${n.unitPrice}`;
    if (!prices.has(key)) {
      prices.set(key, { fuel: n.fuelName, price: n.unitPrice, saved: n.saved });
    }
  });

  const list = [...prices.values()];
  const fuelsWithTwoPrices = new Set(
    list.map((p) => p.fuel).filter((f, i, all) => all.indexOf(f) !== i)
  );

  return (
    <div className="rounded-2xl border border-white/10 bg-[#171C22] p-6 shadow-lg">

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold text-white">Fuel Prices</h2>
        <p className="text-sm text-gray-400">
          Set in <Link to="/settings" className="text-green-400 hover:underline">Settings</Link>.
          A saved reading keeps the price it was first saved at.
        </p>
      </div>

      <div className="mt-5 flex flex-wrap gap-4">
        {list.map((p) => (
          <div
            key={`${p.fuel}-${p.price}`}
            className="min-w-[180px] rounded-xl border border-gray-700 bg-[#0E1116] px-4 py-3"
          >
            <p className="text-sm text-gray-400">
              {p.fuel}
              {fuelsWithTwoPrices.has(p.fuel) && (
                <span> · {p.saved ? "saved readings" : "new readings"}</span>
              )}
            </p>
            <p className="mt-1 text-lg font-semibold text-white">
              {p.price === null ? (
                <span className="text-red-400">No price set</span>
              ) : (
                `${formatMoney(p.price)} / L`
              )}
            </p>
          </div>
        ))}
      </div>

    </div>
  );
}
