import type { ShiftReadingNozzle } from "../../api";

/** What has been typed into one nozzle's row (kept as text until saved) */
export interface ReadingInput {
  opening: string;
  closing: string;
  test: string;
}

export type RowResult =
  | { state: "empty" }
  | { state: "invalid"; message: string }
  | { state: "ok"; litres: number; amount: number };

const filled = (v: string) => v.trim() !== "";

/** Works out a row's litres and amount, or why it cannot be saved */
export function evaluateRow(nozzle: ShiftReadingNozzle, input: ReadingInput): RowResult {
  if (!filled(input.closing)) return { state: "empty" };

  if (!filled(input.opening)) {
    return { state: "invalid", message: "Enter the opening reading" };
  }

  const opening = Number(input.opening);
  const closing = Number(input.closing);
  const test = filled(input.test) ? Number(input.test) : 0;

  if ([opening, closing, test].some((n) => !Number.isFinite(n) || n < 0)) {
    return { state: "invalid", message: "Readings must be numbers of zero or more" };
  }

  if (closing < opening) {
    return { state: "invalid", message: "Closing is lower than opening" };
  }

  if (test > closing - opening) {
    return { state: "invalid", message: "Test litres are more than the meter moved" };
  }

  const litres = closing - opening - test;

  return { state: "ok", litres, amount: litres * (nozzle.unitPrice ?? 0) };
}

/** True when the row differs from what is saved (or is new and filled in) */
export function isChanged(nozzle: ShiftReadingNozzle, input: ReadingInput): boolean {
  if (!nozzle.saved) return filled(input.closing);

  return (
    Number(input.opening) !== nozzle.opening ||
    Number(input.closing) !== nozzle.closing ||
    (filled(input.test) ? Number(input.test) : 0) !== nozzle.testLitres
  );
}

export function inputFromNozzle(n: ShiftReadingNozzle): ReadingInput {
  return {
    opening: n.opening === null ? "" : String(n.opening),
    closing: n.closing === null ? "" : String(n.closing),
    test: n.testLitres ? String(n.testLitres) : "",
  };
}
