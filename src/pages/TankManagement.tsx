import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";

import { getShiftTanks, saveShiftTanks, type ShiftTank, type ShiftTanks } from "../api";
import { useAuthStore } from "../store/authStore";
import { formatNumber, tankStatus, tankStatusText } from "../utils/stationConfig";
import ShiftPicker, { NoShifts, useShiftSelection, withShift } from "../components/shift/ShiftPicker";

interface DipInput {
  opening: string;
  dip: string;
}

const STOCK_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR"];

const inputsFor = (data: ShiftTanks): Record<number, DipInput> =>
  Object.fromEntries(
    data.tanks.map((t) => [
      t.tankId,
      { opening: t.opening === null ? "" : String(t.opening), dip: t.dip === null ? "" : String(t.dip) },
    ])
  );

function isChanged(t: ShiftTank, v: DipInput): boolean {
  if (!v.dip.trim()) return false;
  if (!t.saved) return true;
  return Number(v.opening) !== t.opening || Number(v.dip) !== t.dip;
}

export default function TankManagement() {
  const role = useAuthStore((s) => s.user?.role ?? "");
  const { shifts, selectedId, select, error: shiftsError } = useShiftSelection();

  const [data, setData] = useState<ShiftTanks | null>(null);
  const [inputs, setInputs] = useState<Record<number, DipInput>>({});
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (selectedId === null) return;

    let cancelled = false;
    setData(null);
    setSaveError("");
    setSavedMessage("");

    getShiftTanks(selectedId)
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setInputs(inputsFor(d));
      })
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "Could not load"));

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const canEdit = data?.shift.status === "OPEN" && STOCK_ROLES.includes(role);
  const canOverride = role === "ADMIN" || role === "MANAGER";

  function update(tankId: number, field: keyof DipInput, value: string) {
    setSaveError("");
    setSavedMessage("");
    setInputs((current) => ({ ...current, [tankId]: { ...current[tankId], [field]: value } }));
  }

  async function handleSave() {
    if (!data || selectedId === null) return;

    const changed = data.tanks.filter((t) => isChanged(t, inputs[t.tankId]));

    if (changed.length === 0) {
      setSaveError("Nothing to save. Enter a dip first.");
      return;
    }

    for (const t of changed) {
      const v = inputs[t.tankId];
      if (!v.opening.trim()) return setSaveError(`${t.name}: enter the opening litres.`);
      if (Number(v.dip) < 0 || Number(v.opening) < 0) return setSaveError(`${t.name}: litres cannot be negative.`);
      if (Number(v.dip) > t.capacityLitres) {
        return setSaveError(`${t.name}: the dip is more than the tank holds (${formatNumber(t.capacityLitres)} L).`);
      }
    }

    setSaving(true);
    setSaveError("");

    try {
      const d = await saveShiftTanks(
        selectedId,
        changed.map((t) => ({
          tankId: t.tankId,
          opening: Number(inputs[t.tankId].opening),
          dip: Number(inputs[t.tankId].dip),
        }))
      );
      setData(d);
      setInputs(inputsFor(d));
      setSavedMessage(`Saved ${changed.length} dip${changed.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  const error = shiftsError || loadError;

  if (error) {
    return <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">{error}</div>;
  }

  if (shifts === null) return <p className="py-12 text-center text-gray-400">Loading shifts...</p>;
  if (shifts.length === 0) return <NoShifts title="Tank Management" />;

  const field = (enabled: boolean) =>
    `w-28 rounded-lg p-2 ${enabled ? "bg-bg text-white" : "cursor-not-allowed bg-gray-800 text-gray-400"}`;

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl text-white">Tank Management</h1>
          <p className="text-gray-400">
            What each tank should hold, against what the dip stick says.
          </p>
        </div>
        <ShiftPicker shifts={shifts} selectedId={selectedId} onSelect={select} />
      </div>

      {!data ? (
        <p className="py-12 text-center text-gray-400">Loading...</p>
      ) : (
        <>
          {data.shift.status !== "OPEN" && (
            <p className="rounded-xl border border-gray-700 bg-surface p-4 text-sm text-gray-300">
              This shift is closed. Its dips can no longer be changed.
            </p>
          )}

          {!data.readingsComplete && (
            <p className="text-sm text-yellow-400">
              Some nozzle readings are still missing, so the pump sales below are not final.{" "}
              <Link to={withShift("/daily-entry", selectedId)} className="underline">Daily Entry</Link>
            </p>
          )}

          <div className="overflow-x-auto rounded-2xl bg-surface p-4 sm:p-6">
            <table className="stack-table stack-3 w-full">
              <thead>
                <tr className="border-b border-gray-700 text-left text-sm text-gray-400">
                  <th className="py-3">Tank</th>
                  <th>Opening (L)</th>
                  <th>
                    Received (L){" "}
                    <Link to={withShift("/receipts", selectedId)} className="font-normal text-green-400 hover:underline">
                      deliveries
                    </Link>
                  </th>
                  <th>Pump sales (L)</th>
                  <th>Should hold (L)</th>
                  <th>Dip (L)</th>
                  <th>Gain / loss (L)</th>
                  <th>Level</th>
                  <th></th>
                </tr>
              </thead>

              <tbody>
                {data.tanks.map((t) => {
                  const v = inputs[t.tankId] ?? { opening: "", dip: "" };
                  const opening = v.opening.trim() ? Number(v.opening) : null;
                  const expected = opening === null ? null : opening + t.received - t.sold;
                  const dip = v.dip.trim() ? Number(v.dip) : null;
                  const variance = dip !== null && expected !== null ? dip - expected : null;
                  const level = dip ?? expected;
                  const status = level === null ? null : tankStatus(level, t);
                  const openingLocked = !canEdit || (t.previousDip !== null && !canOverride);
                  const changed = isChanged(t, v);

                  return (
                    <tr key={t.tankId} className="border-b border-gray-800 align-top">
                      <td className="stack-full py-4">
                        <p className="text-white">{t.name}</p>
                        <p className="text-xs text-gray-500">
                          {t.fuelName} · holds {formatNumber(t.capacityLitres)} L
                        </p>
                      </td>

                      <td data-label="Opening (L)" className="py-3">
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          aria-label={`${t.name} opening`}
                          value={v.opening}
                          disabled={openingLocked}
                          onChange={(e) => update(t.tankId, "opening", e.target.value)}
                          className={field(!openingLocked)}
                        />
                        {t.previousDip !== null ? (
                          <p className="mt-1 text-xs text-gray-500">Last dip {formatNumber(t.previousDip)}</p>
                        ) : (
                          canEdit && <p className="mt-1 text-xs text-yellow-500">First dip: enter it</p>
                        )}
                      </td>

                      <td data-label="Received (L)" className="py-4 font-semibold text-cyan-400">{formatNumber(t.received)}</td>

                      <td data-label="Pump sales (L)" className="py-4 font-semibold text-blue-400">{formatNumber(t.sold)}</td>

                      <td data-label="Should hold (L)" className="py-4 font-semibold text-yellow-400">
                        {expected === null ? "—" : formatNumber(expected)}
                      </td>

                      <td data-label="Dip (L)" className="py-3">
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          aria-label={`${t.name} dip`}
                          value={v.dip}
                          disabled={!canEdit}
                          onChange={(e) => update(t.tankId, "dip", e.target.value)}
                          className={field(canEdit)}
                        />
                      </td>

                      <td data-label="Gain / loss (L)"
                        aria-label={`${t.name} variance`}
                        className={`py-4 font-bold ${
                          variance === null
                            ? "text-gray-500"
                            : Math.abs(variance) < 0.0005
                              ? "text-green-400"
                              : variance > 0
                                ? "text-yellow-400"
                                : "text-red-500"
                        }`}
                      >
                        {variance === null ? "—" : formatNumber(variance)}
                      </td>

                      <td data-label="Level" className={`py-4 font-bold ${status ? tankStatusText[status] : "text-gray-500"}`}>
                        {status ?? "—"}
                      </td>

                      <td className="stack-end py-4 text-right">
                        {t.saved && !changed && <CheckCircle2 size={18} className="inline text-green-500" aria-label="Saved" />}
                        {changed && <span className="text-xs font-medium text-yellow-400">Not saved</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {canEdit && (
            <div className="sticky bottom-0 flex items-center justify-end gap-4 border-t border-gray-800 bg-bg/95 py-4 backdrop-blur">
              {saveError && <p role="alert" className="mr-auto text-sm text-red-300">{saveError}</p>}
              {savedMessage && !saveError && <p role="status" className="mr-auto text-sm text-green-400">{savedMessage}</p>}
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="rounded-xl bg-green-600 px-8 py-3 font-semibold text-on-accent hover:bg-green-500 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save dips"}
              </button>
            </div>
          )}
        </>
      )}

    </div>
  );
}
