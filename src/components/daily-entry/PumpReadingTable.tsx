import { CheckCircle2 } from "lucide-react";

import type { ShiftReadingNozzle } from "../../api";
import { currencySymbol, formatNumber } from "../../utils/stationConfig";
import { evaluateRow, isChanged, type ReadingInput } from "./types";

interface Props {
  nozzles: ShiftReadingNozzle[];
  inputs: Record<number, ReadingInput>;
  onChange: (nozzleId: number, field: keyof ReadingInput, value: string) => void;
  canEdit: boolean;
  canOverrideOpening: boolean;
}

export default function PumpReadingTable({
  nozzles,
  inputs,
  onChange,
  canEdit,
  canOverrideOpening,
}: Props) {
  const pumps = [...new Map(nozzles.map((n) => [n.pumpId, n])).values()].sort(
    (a, b) => a.pumpNumber - b.pumpNumber
  );

  const inputClass = (enabled: boolean) =>
    `w-28 rounded-lg p-2.5 lg:p-2 ${
      enabled
        ? "bg-bg text-white"
        : "cursor-not-allowed bg-gray-800 text-gray-400"
    }`;

  return (
    <div className="space-y-6">

      {pumps.map((pump) => (

        <div key={pump.pumpId} className="rounded-2xl border border-white/10 bg-surface p-4 sm:p-6">

          <h2 className="mb-2 text-xl font-bold text-green-400 sm:mb-5 sm:text-2xl">{pump.pumpName}</h2>

          <div className="lg:overflow-x-auto">
            <table className="stack-table stack-3 w-full">

              <thead>
                <tr className="border-b border-gray-700 text-left text-sm text-gray-400">
                  <th className="py-3">Nozzle</th>
                  <th>Attendant</th>
                  <th>Opening</th>
                  <th>Closing</th>
                  <th title="Fuel drawn to test the pump and poured back into the tank">
                    Pump test (L)
                  </th>
                  <th>Litres sold</th>
                  <th>Amount ({currencySymbol()})</th>
                  <th></th>
                </tr>
              </thead>

              <tbody>
                {nozzles
                  .filter((n) => n.pumpId === pump.pumpId)
                  .map((n) => {
                    const input = inputs[n.nozzleId];
                    const result = evaluateRow(n, input);
                    const openingLocked =
                      !canEdit || (n.previousClosing !== null && !canOverrideOpening);
                    const changed = isChanged(n, input);

                    return (
                      <tr key={n.nozzleId} className="border-b border-gray-800 align-top last:border-b-0 lg:last:border-b">

                        <td className="stack-span-2 py-4 font-semibold text-white lg:font-normal">{n.nozzleName}</td>

                        <td className="stack-end py-4 font-semibold text-cyan-400">{n.attendantName}</td>

                        <td className="py-3" data-label="Opening">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            aria-label={`${n.nozzleName} opening`}
                            value={input.opening}
                            disabled={openingLocked}
                            onChange={(e) => onChange(n.nozzleId, "opening", e.target.value)}
                            className={inputClass(!openingLocked)}
                          />
                          {n.previousClosing !== null && (
                            <p className="mt-1 text-xs text-gray-500">
                              Last shift closed at {formatNumber(n.previousClosing)}
                            </p>
                          )}
                          {n.previousClosing === null && canEdit && (
                            <p className="mt-1 text-xs text-yellow-500">First reading: enter it</p>
                          )}
                        </td>

                        <td className="py-3" data-label="Closing">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            aria-label={`${n.nozzleName} closing`}
                            value={input.closing}
                            disabled={!canEdit}
                            onChange={(e) => onChange(n.nozzleId, "closing", e.target.value)}
                            className={inputClass(canEdit)}
                          />
                        </td>

                        <td className="py-3" data-label="Pump test (L)">
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            aria-label={`${n.nozzleName} pump test`}
                            value={input.test}
                            placeholder="0"
                            disabled={!canEdit}
                            onChange={(e) => onChange(n.nozzleId, "test", e.target.value)}
                            className={inputClass(canEdit)}
                          />
                        </td>

                        <td
                          data-label="Litres sold"
                          className={`py-4 font-bold ${
                            result.state === "invalid"
                              ? "text-red-500"
                              : result.state === "ok"
                                ? "text-green-400"
                                : "text-gray-500"
                          }`}
                        >
                          {result.state === "ok" && formatNumber(result.litres)}
                          {result.state === "empty" && "—"}
                          {result.state === "invalid" && (
                            <span className="text-sm font-medium">{result.message}</span>
                          )}
                        </td>

                        <td data-label={`Amount (${currencySymbol()})`} className="py-4 font-bold text-yellow-400">
                          {result.state === "ok" ? formatNumber(result.amount) : "—"}
                        </td>

                        <td className="stack-end py-4 text-right lg:self-auto">
                          {n.saved && !changed && (
                            <CheckCircle2
                              size={18}
                              className="inline text-green-500"
                              aria-label="Saved"
                            />
                          )}
                          {changed && (
                            <span className="text-xs font-medium text-yellow-400">Not saved</span>
                          )}
                        </td>

                      </tr>
                    );
                  })}
              </tbody>

            </table>
          </div>

        </div>

      ))}

    </div>
  );
}
