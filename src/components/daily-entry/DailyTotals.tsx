import { formatMoney, formatNumber } from "../../utils/stationConfig";

export interface FuelTotal {
  code: string;
  name: string;
  litres: number;
  amount: number;
}

interface Props {
  totals: FuelTotal[];
}

export default function DailyTotals({ totals }: Props) {
  const totalLitres = totals.reduce((sum, t) => sum + t.litres, 0);
  const totalSales = totals.reduce((sum, t) => sum + t.amount, 0);

  const card = "rounded-xl border border-white/10 bg-surface p-4 sm:p-5";

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:p-5 lg:grid-cols-3 xl:grid-cols-6">

      {totals.map((t) => (
        <div key={`l-${t.code}`} className={card}>
          <p className="text-sm text-gray-400">{t.name} Sold</p>
          <h2 className="mt-2 text-lg font-bold text-green-400 sm:text-2xl">{formatNumber(t.litres)} L</h2>
        </div>
      ))}

      <div className={card}>
        <p className="text-sm text-gray-400">Total Litres</p>
        <h2 className="mt-2 text-lg font-bold text-cyan-400 sm:text-2xl">{formatNumber(totalLitres)} L</h2>
      </div>

      {totals.map((t) => (
        <div key={`s-${t.code}`} className={card}>
          <p className="text-sm text-gray-400">{t.name} Sales</p>
          <h2 className="mt-2 text-lg font-bold text-yellow-400 sm:text-2xl">{formatMoney(t.amount)}</h2>
        </div>
      ))}

      <div className="rounded-xl bg-green-700 p-4 sm:p-5">
        <p className="text-sm text-on-accent/80">Total Fuel Sales</p>
        <h2 className="mt-2 text-xl font-bold text-on-accent sm:text-3xl">{formatMoney(totalSales)}</h2>
      </div>

    </div>
  );
}
