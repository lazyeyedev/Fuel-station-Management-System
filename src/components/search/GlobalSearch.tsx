import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { create } from "zustand";
import {
  ArrowLeft,
  CalendarDays,
  CornerDownLeft,
  FileText,
  Loader2,
  Search,
  Truck,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { searchStation, type SearchResults } from "../../api";
import { navItems } from "../../routes/navItems";
import { useAuthStore } from "../../store/authStore";
import { currentStationId } from "../../store/configStore";
import { formatShiftDate } from "../../utils/dates";

/*
  The search box in the top bar. Ctrl+K (or ⌘K, or "/") opens it from anywhere.
  Screens are matched straight away on the device; station records
  (customers, attendants, staff, shifts, deliveries) come from the server a
  moment after typing stops.
*/

/** Extra words people use for each screen */
const PAGE_WORDS: Record<string, string> = {
  "/": "home overview today sales summary chart",
  "/shift-assignment": "start shift open new shift rota who is on which pump nozzle",
  "/daily-entry": "meter readings opening closing litres pump test",
  "/payments": "cash momo mobile money card coupon handed in attendant money",
  "/cash-expenses": "expense spent paid out petty cash",
  "/customer-accounts": "credit customer account owing debt statement balance pay",
  "/shift-closing": "close shift end of shift cash box count shortage over bank deposit",
  "/receipts": "delivery deliveries waybill tanker supplier truck fuel received",
  "/tank-management": "tank dip dipping stock level loss gain wet stock",
  "/attendants": "pump attendant staff workers",
  "/reports": "report excel print export sales stock banking",
  "/users": "user account login staff password role access",
  "/account": "my account password change appearance dark mode light mode theme",
  "/settings": "settings setup station prices fuel price pumps nozzles tanks currency brand",
  "/developer-tools": "developer database tools",
};

type Item = {
  key: string;
  group: string;
  title: string;
  detail?: string;
  icon: LucideIcon;
  to: string;
};

const EMPTY: SearchResults = { customers: [], attendants: [], users: [], shifts: [], deliveries: [] };

function isTyping(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

/** Whether the search dialog is showing; the top bar has two buttons that open it */
const useSearchOpen = create<{ open: boolean; setOpen: (open: boolean | ((o: boolean) => boolean)) => void }>((set) => ({
  open: false,
  setOpen: (open) => set((s) => ({ open: typeof open === "function" ? open(s.open) : open })),
}));

const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Large screens: looks like a search field */
export function SearchField() {
  const setOpen = useSearchOpen((s) => s.setOpen);
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="flex w-full max-w-md items-center gap-2 rounded-xl border border-border bg-bg px-3 py-2 text-left text-sm text-text-secondary transition-colors hover:border-text-secondary"
    >
      <Search size={16} className="shrink-0" />
      <span className="flex-1 truncate">Search customers, shifts, waybills…</span>
      <kbd className="rounded-md border border-border px-1.5 py-0.5 font-sans text-[11px]">{mac ? "⌘K" : "Ctrl K"}</kbd>
    </button>
  );
}

/** Phones and tablets: an icon */
export function SearchButton() {
  const setOpen = useSearchOpen((s) => s.setOpen);
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label="Search"
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border bg-bg text-text-secondary transition-colors hover:text-text-primary"
    >
      <Search size={18} />
    </button>
  );
}

/** Mount once: the keyboard shortcuts and the dialog itself */
export default function SearchHost() {
  const open = useSearchOpen((s) => s.open);
  const setOpen = useSearchOpen((s) => s.setOpen);

  // Ctrl+K / ⌘K anywhere, or "/" when not typing in a field
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "/" && !isTyping(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  return open ? <SearchDialog onClose={() => setOpen(false)} /> : null;
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const role = useAuthStore((s) => s.user?.role);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResults>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    inputRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // Ask the server once typing pauses; cancel the previous question if still running
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) {
      setResults(EMPTY);
      setLoading(false);
      setFailed(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      searchStation(currentStationId(), text, ctrl.signal)
        .then((r) => {
          setResults(r);
          setFailed(false);
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setFailed(true);
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, 180);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [q]);

  const items = useMemo<Item[]>(() => {
    const text = q.trim().toLowerCase();
    const words = text.split(/\s+/).filter(Boolean);

    const pages = [...navItems, { label: "My account", path: "/account", icon: UserCog }]
      .filter((p) => !("roles" in p) || !p.roles || (role && p.roles.includes(role)))
      .filter((p) => {
        if (!words.length) return p.path !== "/developer-tools";
        const hay = `${p.label} ${PAGE_WORDS[p.path] ?? ""}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .slice(0, words.length ? 5 : 8)
      .map<Item>((p) => ({ key: `page:${p.path}`, group: "Screens", title: p.label, icon: p.icon, to: p.path }));

    const out: Item[] = [...pages];
    for (const s of results.shifts) {
      const closed = s.detail.endsWith("closed");
      out.push({
        key: `shift:${s.id}`,
        group: "Shifts",
        title: `${formatShiftDate(s.title)} · ${s.detail.split(" · ")[0]}`,
        detail: closed ? "Closed · open Shift Closing" : "Open · go to Daily Entry",
        icon: CalendarDays,
        to: closed ? `/shift-closing?shift=${s.id}` : `/daily-entry?shift=${s.id}`,
      });
    }
    for (const c of results.customers)
      out.push({ key: `customer:${c.id}`, group: "Credit customers", title: c.title, detail: c.detail, icon: Wallet, to: `/customer-accounts?customer=${c.id}` });
    for (const d of results.deliveries)
      out.push({ key: `delivery:${d.id}:${d.title}`, group: "Deliveries", title: d.title, detail: d.detail, icon: Truck, to: `/receipts?shift=${d.id}` });
    for (const a of results.attendants)
      out.push({ key: `attendant:${a.id}`, group: "Attendants", title: a.title, detail: a.detail, icon: Users, to: "/attendants" });
    for (const u of results.users)
      out.push({ key: `user:${u.id}`, group: "Staff accounts", title: u.title, detail: u.detail, icon: UserCog, to: "/users" });
    return out;
  }, [q, results, role]);

  useEffect(() => setActive(0), [items.length, q]);

  // Keep the highlighted row in view
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = useCallback(
    (item: Item | undefined) => {
      if (!item) return;
      onClose();
      navigate(item.to);
    },
    [navigate, onClose]
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(items[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    }
  };

  const text = q.trim();
  const nothing = text.length >= 2 && !loading && !failed && items.length === 0;

  let lastGroup = "";

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-start justify-center sm:p-4 sm:pt-[10vh]" onKeyDown={onKeyDown}>
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden="true" />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        className="relative flex h-full w-full flex-col overflow-hidden bg-surface shadow-2xl sm:h-auto sm:max-h-[70vh] sm:max-w-xl sm:rounded-2xl sm:border sm:border-border"
      >
        <div className="flex items-center gap-2 border-b border-border px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4 sm:py-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-text-secondary hover:text-text-primary sm:hidden"
          >
            <ArrowLeft size={20} />
          </button>
          <Search size={18} className="hidden shrink-0 text-text-secondary sm:block" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            role="combobox"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={items[active] ? `search-item-${active}` : undefined}
            aria-label="Search the station"
            placeholder="Customer, attendant, waybill, truck or a date like 20 nov"
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            className="min-w-0 flex-1 bg-transparent py-2 text-base text-text-primary outline-none placeholder:text-text-secondary"
          />
          {loading && <Loader2 size={18} className="shrink-0 animate-spin text-text-secondary" aria-label="Searching" />}
          <kbd className="hidden rounded-md border border-border px-1.5 py-0.5 text-[11px] text-text-secondary sm:block">Esc</kbd>
        </div>

        <div ref={listRef} id="search-results" role="listbox" aria-label="Results" className="flex-1 overflow-y-auto overscroll-contain p-2">
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            const Icon = item.icon;
            return (
              <div key={item.key}>
                {header && <div className="px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-text-secondary">{header}</div>}
                <div
                  id={`search-item-${i}`}
                  data-index={i}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(item)}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 ${i === active ? "bg-primary/15" : ""}`}
                >
                  <Icon size={18} className={`shrink-0 ${i === active ? "text-primary" : "text-text-secondary"}`} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-text-primary">{item.title}</div>
                    {item.detail && <div className="truncate text-xs text-text-secondary">{item.detail}</div>}
                  </div>
                  {i === active && <CornerDownLeft size={14} className="hidden shrink-0 text-text-secondary sm:block" />}
                </div>
              </div>
            );
          })}

          {nothing && (
            <div className="px-4 py-10 text-center text-sm text-text-secondary">
              <FileText size={28} className="mx-auto mb-2 opacity-60" />
              Nothing matches “{text}”.
              <div className="mt-1 text-xs">Try part of a name, a phone number, a waybill or a date like 20/11.</div>
            </div>
          )}
          {failed && (
            <div role="alert" className="px-4 py-6 text-center text-sm text-red-400">
              Search isn't working right now. Check the connection and try again.
            </div>
          )}
          {text.length === 1 && <div className="px-4 py-3 text-xs text-text-secondary">Keep typing to search records…</div>}
        </div>

        <div className="hidden items-center gap-4 border-t border-border px-4 py-2 text-[11px] text-text-secondary sm:flex">
          <span>↑ ↓ to move</span>
          <span>Enter to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>,
    document.body
  );
}
