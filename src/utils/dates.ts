import type { Shift } from "../api";

/** Today's date on this computer, as YYYY-MM-DD (not UTC, which can be a day off) */
export function localDateString(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** "2026-11-29" -> "Sun 29 Nov 2026" */
export function formatShiftDate(value: string): string {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export const shiftTypeLabel: Record<Shift["shift_type"], string> = {
  MORNING: "Morning",
  AFTERNOON: "Afternoon",
  NIGHT: "Night",
};

export function shiftLabel(shift: {
  shiftDate: string;
  shiftType: Shift["shift_type"];
  status: Shift["status"];
}): string {
  const status = shift.status === "OPEN" ? "open" : shift.status.toLowerCase();
  return `${formatShiftDate(shift.shiftDate)} · ${shiftTypeLabel[shift.shiftType]} (${status})`;
}

/** Now on this computer, as YYYY-MM-DDTHH:mm (for datetime-local inputs) */
export function localDateTimeString(date = new Date()): string {
  const h = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${localDateString(date)}T${h}:${min}`;
}
