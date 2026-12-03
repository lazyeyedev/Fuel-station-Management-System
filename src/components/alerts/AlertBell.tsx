import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AlertTriangle, Bell, CheckCheck, CircleAlert, Info, Loader2, RefreshCw, X } from "lucide-react";

import { getStationAlerts, type AlertSeverity, type StationAlert } from "../../api";
import { useAuthStore } from "../../store/authStore";
import { currentStationId } from "../../store/configStore";
import { formatShiftDate, localDateString, shiftTypeLabel } from "../../utils/dates";
import { formatMoney, formatNumber } from "../../utils/stationConfig";

/*
  The bell. Alerts are worked out by the server from the station's own data
  (low tanks, shortages, open shifts, customers over their limit), so they go
  away by themselves once the problem is fixed. Which ones a person has seen
  is remembered on this device.
*/

const REFRESH_MS = 60_000;
/** Let the first screen load before asking for alerts */
const STARTUP_DELAY_MS = 1500;

const shortDate = (d: string) => formatShiftDate(d).replace(/ \d{4}$/, "");
const litres = (n: number) => `${formatNumber(n).replace(/\.00$/, "")} L`;

export function alertText(a: StationAlert): { title: string; detail: string } {
  switch (a.kind) {
    case "tank-level":
      return {
        title: a.level === "low" ? `${a.tank} is low` : `${a.tank} is getting low`,
        detail: `${a.pct}% left · ${litres(a.litres)} of ${litres(a.capacity)} · dip from ${shortDate(a.shiftDate)} ${shiftTypeLabel[a.shiftType]}`,
      };
    case "shift-left-open":
      return {
        title: `${shiftTypeLabel[a.shiftType]} shift of ${shortDate(a.shiftDate)} is still open`,
        detail: "Close it so its sales and cash count in the reports.",
      };
    case "readings-missing":
      return {
        title: "Meter readings missing",
        detail: `${a.entered} of ${a.assigned} nozzles read for ${shortDate(a.shiftDate)} ${shiftTypeLabel[a.shiftType]}`,
      };
    case "attendant-short":
      return {
        title: `${a.attendant} was ${formatMoney(a.amount)} short`,
        detail: `${shortDate(a.shiftDate)} · ${shiftTypeLabel[a.shiftType]} shift`,
      };
    case "cash-short":
      return {
        title: `Cash box was ${formatMoney(a.amount)} short`,
        detail: `Counted at closing · ${shortDate(a.shiftDate)} ${shiftTypeLabel[a.shiftType]}`,
      };
    case "tank-loss":
      return {
        title: `${a.tank} is ${litres(a.litres)} down`,
        detail: `${a.pct}% of what was sold · ${shortDate(a.shiftDate)} ${shiftTypeLabel[a.shiftType]}`,
      };
    case "over-credit-limit":
      return {
        title: `${a.customer} is over the credit limit`,
        detail: `Owes ${formatMoney(a.balance)} · limit ${formatMoney(a.limit)}`,
      };
  }
}

const ICON: Record<AlertSeverity, { icon: typeof Info; cls: string }> = {
  danger: { icon: CircleAlert, cls: "text-red-400" },
  warning: { icon: AlertTriangle, cls: "text-yellow-400" },
  info: { icon: Info, cls: "text-blue-400" },
};

const seenKey = (userId: number) => `fuel-station-seen-alerts:${userId}`;

function readSeen(userId: number): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(seenKey(userId)) || "[]") as string[]);
  } catch {
    return new Set();
  }
}

function writeSeen(userId: number, ids: Set<string>) {
  try {
    localStorage.setItem(seenKey(userId), JSON.stringify([...ids]));
  } catch {
    /* private browsing: forgotten when the tab closes */
  }
}

export default function AlertBell() {
  const userId = useAuthStore((s) => s.user?.id ?? 0);
  const navigate = useNavigate();
  const location = useLocation();

  const [alerts, setAlerts] = useState<StationAlert[] | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState<Set<string>>(() => readSeen(userId));
  /** Alerts that were new when the panel was opened keep their dot until it closes */
  const [newWhenOpened, setNewWhenOpened] = useState<Set<string>>(new Set());

  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await getStationAlerts(currentStationId(), localDateString());
      setAlerts(list);
      setError(false);
      // Forget ids that no longer exist, so the list doesn't grow forever
      setSeen((prev) => {
        const keep = new Set(list.map((a) => a.id).filter((id) => prev.has(id)));
        if (keep.size !== prev.size) writeSeen(userId, keep);
        return keep;
      });
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  // First check a moment after the app opens, so the screen's own data comes
  // first; then after moving to another screen (things may have been saved),
  // every minute while the app is showing, and when it comes back to the front.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) {
      void load();
      return;
    }
    started.current = true;
    const timer = window.setTimeout(() => void load(), STARTUP_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [load, location.pathname]);

  useEffect(() => {
    const tick = () => document.visibilityState === "visible" && void load();
    const timer = window.setInterval(tick, REFRESH_MS);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [load]);

  const unseen = (alerts ?? []).filter((a) => !seen.has(a.id));
  const urgent = unseen.some((a) => a.severity === "danger");

  const markAllSeen = useCallback(() => {
    if (!alerts) return;
    const all = new Set([...seen, ...alerts.map((a) => a.id)]);
    setSeen(all);
    writeSeen(userId, all);
  }, [alerts, seen, userId]);

  const toggle = () => {
    if (open) return close();
    setNewWhenOpened(new Set(unseen.map((a) => a.id)));
    setOpen(true);
    markAllSeen();
    void load();
  };

  const close = useCallback(() => {
    setOpen(false);
    setNewWhenOpened(new Set());
  }, []);

  // Close on Escape or a tap outside
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        buttonRef.current?.focus();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !buttonRef.current?.contains(t)) close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open, close]);

  const label = unseen.length ? `Alerts: ${unseen.length} new` : "Alerts";

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={label}
        className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-bg text-text-secondary transition-colors hover:text-text-primary"
      >
        <Bell size={18} />
        {unseen.length > 0 && (
          <span
            aria-hidden="true"
            className={`absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold leading-none text-on-accent ${
              urgent ? "bg-red-600" : "bg-yellow-600"
            }`}
          >
            {unseen.length > 9 ? "9+" : unseen.length}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Alerts"
          className="fixed inset-x-2 top-[calc(4.25rem+env(safe-area-inset-top))] z-50 flex max-h-[calc(100dvh-5.5rem)] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:max-h-[70vh] sm:w-[26rem]"
        >
          <div className="flex items-center gap-2 border-b border-border px-4 py-3">
            <h2 className="flex-1 font-semibold text-text-primary">Alerts</h2>
            <button
              type="button"
              onClick={() => void load()}
              aria-label="Refresh alerts"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:text-text-primary"
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            </button>
            <button
              type="button"
              onClick={close}
              aria-label="Close alerts"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:text-text-primary"
            >
              <X size={18} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain">
            {error && !alerts && (
              <p role="alert" className="px-4 py-6 text-center text-sm text-red-400">
                Couldn't load alerts. Check the connection.
              </p>
            )}
            {alerts === null && !error && (
              <p className="px-4 py-6 text-center text-sm text-text-secondary">Loading…</p>
            )}
            {alerts?.length === 0 && (
              <div className="px-4 py-10 text-center">
                <CheckCheck size={28} className="mx-auto mb-2 text-green-400" />
                <p className="font-medium text-text-primary">All clear</p>
                <p className="text-sm text-text-secondary">Nothing needs attention right now.</p>
              </div>
            )}
            <ul>
              {alerts?.map((a) => {
                const { title, detail } = alertText(a);
                const { icon: Icon, cls } = ICON[a.severity];
                const isNew = newWhenOpened.has(a.id);
                return (
                  <li key={a.id} className="border-b border-border last:border-b-0">
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        navigate(a.link);
                      }}
                      className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-white/5"
                    >
                      <Icon size={18} className={`mt-0.5 shrink-0 ${cls}`} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-text-primary">{title}</span>
                        <span className="block text-xs text-text-secondary">{detail}</span>
                      </span>
                      {isNew && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="New" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {alerts && alerts.length > 0 && (
            <p className="border-t border-border px-4 py-2 text-[11px] text-text-secondary">
              Alerts clear by themselves once the problem is fixed.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
