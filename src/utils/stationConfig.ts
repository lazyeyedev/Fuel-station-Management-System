import { useConfigStore } from "../store/configStore";
import type { ConfigTank } from "../api";

const SYMBOLS: Record<string, string> = {
  GHS: "GH₵",
  NGN: "₦",
  KES: "KSh",
  UGX: "USh",
  TZS: "TSh",
  RWF: "FRw",
  ZMW: "ZK",
  ZAR: "R",
  XOF: "CFA",
  XAF: "FCFA",
  USD: "$",
  EUR: "€",
  GBP: "£",
};

export const CURRENCY_CODES = Object.keys(SYMBOLS);

export function symbolFor(code: string): string {
  return SYMBOLS[code] ?? code;
}

/**
 * The station's currency symbol. Pages only render after the configuration has
 * loaded, and they re-render when it changes, so reading the store here is safe.
 */
export function currencySymbol(): string {
  const code = useConfigStore.getState().config?.station?.currency ?? "GHS";
  return symbolFor(code);
}

export function formatNumber(value: number): string {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** The space is a no-break space, so "GH₵ 1,250.00" never splits across two lines. */
export function formatMoney(value: number): string {
  return `${currencySymbol()}\u00a0${formatNumber(value)}`;
}

export type TankStatus = "LOW" | "WARNING" | "NORMAL";

/** A tank's alert level, using the percentages set for that tank. */
export function tankStatus(
  litres: number,
  tank: Pick<ConfigTank, "capacityLitres" | "lowLevelPct" | "warningLevelPct">
): TankStatus {
  const pct = tank.capacityLitres > 0 ? (litres / tank.capacityLitres) * 100 : 0;

  if (pct <= tank.lowLevelPct) return "LOW";
  if (pct <= tank.warningLevelPct) return "WARNING";
  return "NORMAL";
}

export const tankStatusText: Record<TankStatus, string> = {
  LOW: "text-red-500",
  WARNING: "text-yellow-400",
  NORMAL: "text-green-400",
};

export const tankStatusBar: Record<TankStatus, string> = {
  LOW: "bg-red-500",
  WARNING: "bg-yellow-400",
  NORMAL: "bg-green-500",
};
