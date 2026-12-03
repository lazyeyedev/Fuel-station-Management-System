import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { getShifts, type Shift } from "../../api";
import { currentStationId } from "../../store/configStore";
import { useDailyStore } from "../../store/dailyStore";
import { shiftLabel } from "../../utils/dates";

/**
 * Which shift a page is working on. Remembered in the address (?shift=12) so
 * moving between Daily Entry, Payment Summary, Expenses and Closing keeps it.
 */
export function useShiftSelection() {
  const currentShiftId = useDailyStore((s) => s.shiftId);
  const [searchParams, setSearchParams] = useSearchParams();

  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [error, setError] = useState("");

  const refreshShifts = useCallback(() => {
    getShifts(currentStationId())
      .then(setShifts)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load shifts"));
  }, []);

  useEffect(refreshShifts, [refreshShifts]);

  const requested = Number(searchParams.get("shift"));

  const selectedId = useMemo(() => {
    if (!shifts || shifts.length === 0) return null;
    if (shifts.some((s) => s.id === requested)) return requested;
    if (currentShiftId && shifts.some((s) => s.id === currentShiftId)) return currentShiftId;
    return (shifts.find((s) => s.status === "OPEN") ?? shifts[0]).id;
  }, [shifts, requested, currentShiftId]);

  const select = useCallback(
    (id: number) => setSearchParams({ shift: String(id) }),
    [setSearchParams]
  );

  return { shifts, selectedId, select, error, refreshShifts };
}

interface PickerProps {
  shifts: Shift[];
  selectedId: number | null;
  onSelect: (id: number) => void;
}

export default function ShiftPicker({ shifts, selectedId, onSelect }: PickerProps) {
  return (
    <label className="text-sm text-gray-400">
      <span className="mb-1 block">Shift</span>
      <select
        value={selectedId ?? ""}
        onChange={(e) => onSelect(Number(e.target.value))}
        className="rounded-xl border border-gray-700 bg-surface px-4 py-2 text-white"
      >
        {shifts.map((s) => (
          <option key={s.id} value={s.id}>
            {shiftLabel({ shiftDate: s.shift_date, shiftType: s.shift_type, status: s.status })}
          </option>
        ))}
      </select>
    </label>
  );
}

export function NoShifts({ title }: { title: string }) {
  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold text-white">{title}</h1>
      <div className="rounded-2xl border border-white/10 bg-surface p-4 sm:p-6">
        <p className="text-gray-300">There are no shifts yet.</p>
        <p className="mt-1 text-gray-400">
          Start one in{" "}
          <Link to="/shift-assignment" className="text-green-400 hover:underline">
            Shift Assignment
          </Link>
          .
        </p>
      </div>
    </div>
  );
}

/** Keeps the chosen shift when following a link to another shift page */
export function withShift(path: string, shiftId: number | null): string {
  return shiftId ? `${path}?shift=${shiftId}` : path;
}
