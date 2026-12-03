import type { AttendantMoney, AttendantReconciliation } from "../../api";
import { formatMoney } from "../../utils/stationConfig";

export type MoneyInput = Record<keyof AttendantMoney, string>;

const FIELDS: [keyof AttendantMoney, string][] = [
  ["cash", "Cash"],
  ["momo", "MoMo"],
  ["card", "Card"],
  ["coupon", "Coupon"],
  ["credit", "Credit"],
];

export const handedInFrom = (v: MoneyInput) =>
  FIELDS.reduce((sum, [key]) => sum + Number(v[key] || 0), 0);

interface Props {
  attendant: AttendantReconciliation;
  values: MoneyInput;
  onChange: (field: keyof AttendantMoney, value: string) => void;
  disabled: boolean;
}

export default function AttendantCard({ attendant, values, onChange, disabled }: Props) {
  const handedIn = handedInFrom(values);
  const variance = handedIn + attendant.attendantExpenses - attendant.expected;

  return (
    <div className="space-y-6 rounded-2xl bg-surface p-4 sm:p-6">

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-2xl font-bold text-white">{attendant.name}</h2>
        <p className="font-semibold text-yellow-400">
          Should have collected: {formatMoney(attendant.expected)}
        </p>
      </div>

      <div>
        <h3 className="mb-3 font-semibold text-green-400">Sales by nozzle</h3>
        {attendant.nozzles.length === 0 ? (
          <p className="text-sm text-gray-400">No readings saved yet.</p>
        ) : (
          attendant.nozzles.map((n) => (
            <div key={n.name} className="flex justify-between py-1 text-gray-200">
              <span>{n.name}</span>
              <span className="font-bold">{formatMoney(n.amount)}</span>
            </div>
          ))
        )}
      </div>

      {attendant.attendantExpenses > 0 && (
        <div className="flex justify-between rounded-xl bg-bg p-4">
          <span className="text-gray-300">Paid out for approved expenses</span>
          <span className="font-bold text-orange-400">{formatMoney(attendant.attendantExpenses)}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {FIELDS.map(([key, label]) => (
          <label key={key} className="text-xs text-gray-400">
            {label}
            <input
              type="number"
              inputMode="decimal"
              min="0"
              aria-label={`${attendant.name} ${label}`}
              value={values[key]}
              placeholder="0"
              disabled={disabled || key === "credit"}
              title={key === "credit" ? "Comes from the credit sales recorded for this shift" : undefined}
              onChange={(e) => onChange(key, e.target.value)}
              className="mt-2 w-full rounded-lg bg-bg p-2 text-center text-white disabled:cursor-not-allowed disabled:text-gray-400"
            />
          </label>
        ))}
      </div>

      <p className="-mt-3 text-xs text-gray-500">
        Credit is filled in from the credit sales recorded for this shift.
      </p>

      <div className="flex justify-between border-t border-gray-700 pt-4">
        <div>
          <p className="text-gray-400">Handed in</p>
          <h2 className="text-2xl font-bold text-green-400">{formatMoney(handedIn)}</h2>
        </div>

        <div className="text-right">
          <p className="text-gray-400">{variance < -0.004 ? "Short" : variance > 0.004 ? "Over" : "Balanced"}</p>
          <h2
            aria-label={`${attendant.name} variance`}
            className={`text-2xl font-bold ${
              Math.abs(variance) < 0.005 ? "text-green-400" : variance < 0 ? "text-red-500" : "text-yellow-400"
            }`}
          >
            {formatMoney(variance)}
          </h2>
        </div>
      </div>

    </div>
  );
}
