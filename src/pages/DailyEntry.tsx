import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  getShiftReadings,
  getShifts,
  saveShiftReadings,
  type Shift,
  type ShiftReadings,
} from "../api";
import { currentStationId } from "../store/configStore";
import { useAuthStore } from "../store/authStore";
import { useDailyStore } from "../store/dailyStore";
import { shiftLabel } from "../utils/dates";

import FuelPriceCard from "../components/daily-entry/FuelPriceCard";
import PumpReadingTable from "../components/daily-entry/PumpReadingTable";
import DailyTotals, { type FuelTotal } from "../components/daily-entry/DailyTotals";
import {
  evaluateRow,
  inputFromNozzle,
  isChanged,
  type ReadingInput,
} from "../components/daily-entry/types";

const panel = "rounded-2xl border border-white/10 bg-surface p-6";

function inputsFor(data: ShiftReadings): Record<number, ReadingInput> {
  return Object.fromEntries(data.nozzles.map((n) => [n.nozzleId, inputFromNozzle(n)]));
}

export default function DailyEntry() {
  const role = useAuthStore((s) => s.user?.role);
  const currentShiftId = useDailyStore((s) => s.shiftId);
  const applyShiftReadings = useDailyStore((s) => s.applyShiftReadings);

  const [searchParams, setSearchParams] = useSearchParams();

  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [data, setData] = useState<ShiftReadings | null>(null);
  const [inputs, setInputs] = useState<Record<number, ReadingInput>>({});

  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [saving, setSaving] = useState(false);

  /* ----- which shift ----- */

  useEffect(() => {
    getShifts(currentStationId())
      .then(setShifts)
      .catch((err) => setLoadError(err instanceof Error ? err.message : "Could not load shifts"));
  }, []);

  const requested = Number(searchParams.get("shift"));

  const selectedId = useMemo(() => {
    if (!shifts || shifts.length === 0) return null;
    if (shifts.some((s) => s.id === requested)) return requested;
    if (currentShiftId && shifts.some((s) => s.id === currentShiftId)) return currentShiftId;
    return (shifts.find((s) => s.status === "OPEN") ?? shifts[0]).id;
  }, [shifts, requested, currentShiftId]);

  /* ----- that shift's readings ----- */

  useEffect(() => {
    if (selectedId === null) return;

    let cancelled = false;
    setData(null);
    setSaveError("");
    setSavedMessage("");

    getShiftReadings(selectedId)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setInputs(inputsFor(result));
        if (result.shift.status === "OPEN") applyShiftReadings(result);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Could not load the readings");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedId, applyShiftReadings]);

  const isOpen = data?.shift.status === "OPEN";
  const canEnter = role === "ADMIN" || role === "MANAGER" || role === "SUPERVISOR";
  const canEdit = isOpen && canEnter;
  const canOverrideOpening = role === "ADMIN" || role === "MANAGER";

  /* ----- totals (as typed, before saving) ----- */

  const totals = useMemo<FuelTotal[]>(() => {
    if (!data) return [];

    const byFuel = new Map<string, FuelTotal>();

    data.nozzles.forEach((n) => {
      const entry = byFuel.get(n.fuelCode) ?? { code: n.fuelCode, name: n.fuelName, litres: 0, amount: 0 };
      const result = inputs[n.nozzleId] ? evaluateRow(n, inputs[n.nozzleId]) : { state: "empty" as const };

      if (result.state === "ok") {
        entry.litres += result.litres;
        entry.amount += result.amount;
      }

      byFuel.set(n.fuelCode, entry);
    });

    return [...byFuel.values()];
  }, [data, inputs]);

  const changedCount = data
    ? data.nozzles.filter((n) => inputs[n.nozzleId] && isChanged(n, inputs[n.nozzleId])).length
    : 0;

  /* ----- actions ----- */

  function updateInput(nozzleId: number, field: keyof ReadingInput, value: string) {
    setSavedMessage("");
    setSaveError("");
    setInputs((current) => ({ ...current, [nozzleId]: { ...current[nozzleId], [field]: value } }));
  }

  async function handleSave() {
    if (!data || selectedId === null) return;

    setSaveError("");
    setSavedMessage("");

    const changed = data.nozzles.filter((n) => isChanged(n, inputs[n.nozzleId]));

    if (changed.length === 0) {
      setSaveError("Nothing to save. Enter a closing reading first.");
      return;
    }

    for (const n of changed) {
      const result = evaluateRow(n, inputs[n.nozzleId]);

      if (result.state === "invalid") {
        setSaveError(`${n.nozzleName}: ${result.message}.`);
        return;
      }

      if (n.unitPrice === null) {
        setSaveError(`There is no price for ${n.fuelName}. Set it in Settings first.`);
        return;
      }
    }

    setSaving(true);

    try {
      const result = await saveShiftReadings(
        selectedId,
        changed.map((n) => {
          const input = inputs[n.nozzleId];
          return {
            nozzleId: n.nozzleId,
            opening: Number(input.opening),
            closing: Number(input.closing),
            testLitres: input.test.trim() ? Number(input.test) : 0,
          };
        })
      );

      setData(result);
      setInputs(inputsFor(result));
      applyShiftReadings(result);

      const remaining = result.nozzles.filter((n) => !n.saved).length;
      setSavedMessage(
        `Saved ${changed.length} reading${changed.length === 1 ? "" : "s"}.` +
          (remaining > 0 ? ` ${remaining} nozzle${remaining === 1 ? "" : "s"} still to enter.` : " All nozzles are in.")
      );
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save the readings");
    } finally {
      setSaving(false);
    }
  }

  /* ----- render ----- */

  if (loadError) {
    return <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">{loadError}</div>;
  }

  if (shifts === null) {
    return <p className="py-12 text-center text-gray-400">Loading shifts...</p>;
  }

  if (shifts.length === 0) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold sm:text-3xl text-white">Daily Entry</h1>
        <div className={panel}>
          <p className="text-gray-300">There are no shifts yet.</p>
          <p className="mt-1 text-gray-400">
            Readings are entered for a shift. First assign attendants to nozzles in{" "}
            <Link to="/shift-assignment" className="text-green-400 hover:underline">Shift Assignment</Link>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-end justify-between gap-4">

        <div>
          <h1 className="text-2xl font-bold sm:text-3xl text-white">Daily Entry</h1>
          <p className="text-gray-400">Meter readings for each nozzle at the end of the shift.</p>
        </div>

        <label className="text-sm text-gray-400">
          <span className="mb-1 block">Shift</span>
          <select
            value={selectedId ?? ""}
            onChange={(e) => setSearchParams({ shift: e.target.value })}
            className="rounded-xl border border-gray-700 bg-surface px-4 py-2 text-white"
          >
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {shiftLabel({ shiftDate: s.shift_date, shiftType: s.shift_type, status: s.status })}
              </option>
            ))}
          </select>
        </label>

      </div>

      {!data ? (
        <p className="py-12 text-center text-gray-400">Loading readings...</p>
      ) : (
        <>
          {!isOpen && (
            <p className="rounded-xl border border-gray-700 bg-surface p-4 text-sm text-gray-300">
              This shift is closed. Its readings are shown for reference and can no longer be changed.
            </p>
          )}

          {isOpen && !canEnter && (
            <p className="rounded-xl border border-gray-700 bg-surface p-4 text-sm text-gray-300">
              You can view these readings. A supervisor or manager enters them.
            </p>
          )}

          {data.unassignedNozzles > 0 && (
            <p className="text-sm text-yellow-400">
              {data.unassignedNozzles} nozzle{data.unassignedNozzles === 1 ? " is" : "s are"} not
              part of this shift, so {data.unassignedNozzles === 1 ? "it is" : "they are"} not listed.
            </p>
          )}

          <FuelPriceCard nozzles={data.nozzles} />

          <PumpReadingTable
            nozzles={data.nozzles}
            inputs={inputs}
            onChange={updateInput}
            canEdit={canEdit}
            canOverrideOpening={canOverrideOpening}
          />

          <DailyTotals totals={totals} />

          {canEdit && (
            <div className="sticky bottom-0 -mx-3 flex flex-wrap items-center justify-end gap-3 border-t border-gray-800 bg-bg/95 px-3 py-3 backdrop-blur sm:mx-0 sm:gap-4 sm:px-0 sm:py-4">
              {saveError && (
                <p role="alert" className="mr-auto text-sm text-red-300">{saveError}</p>
              )}
              {savedMessage && !saveError && (
                <p role="status" className="mr-auto text-sm text-green-400">{savedMessage}</p>
              )}
              {!saveError && !savedMessage && changedCount > 0 && (
                <p className="mr-auto text-sm text-yellow-400">
                  {changedCount} reading{changedCount === 1 ? "" : "s"} not saved yet
                </p>
              )}

              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="w-full rounded-xl bg-green-600 px-8 py-3 font-semibold text-on-accent hover:bg-green-500 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {saving ? "Saving..." : "Save readings"}
              </button>
            </div>
          )}
        </>
      )}

    </div>
  );
}
