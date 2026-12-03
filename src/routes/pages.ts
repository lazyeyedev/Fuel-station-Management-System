import { lazy, type ComponentType, type LazyExoticComponent } from "react";

import Dashboard from "../pages/Dashboard";
import DailyEntry from "../pages/DailyEntry";
import PaymentSummary from "../pages/PaymentSummary";
import ShiftClosing from "../pages/ShiftClosing";
import TankManagement from "../pages/TankManagement";

/*
  Each screen is its own small download, fetched the first time it is opened.
  A phone on slow mobile data only downloads the screens it uses, and the
  first screen appears sooner. Once the app is idle, the rest are fetched
  quietly in the background so moving between screens stays instant.
*/

type Loader = () => Promise<{ default: ComponentType }>;

const loaders = {
  ShiftAssignment: () => import("../pages/ShiftAssignment"),
  CashExpenses: () => import("../pages/CashExpenses"),
  CustomerAccounts: () => import("../pages/CustomerAccounts"),
  Receipts: () => import("../pages/Receipts"),
  Attendants: () => import("../pages/Attendants"),
  Reports: () => import("../pages/Reports"),
  DeveloperTools: () => import("../pages/DeveloperTools"),
  Settings: () => import("../pages/Settings"),
  Users: () => import("../pages/Users"),
  Account: () => import("../pages/Account"),
} satisfies Record<string, Loader>;

type Name = keyof typeof loaders;

/**
 * After a new version is installed, an old open tab may ask for a file that
 * no longer exists. Reload once to pick up the new version instead of
 * showing a broken screen.
 */
function withReload(load: Loader): Loader {
  return () =>
    load().catch((err) => {
      const key = "fuel-station-reloaded-for-update";
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, "1");
        window.location.reload();
        return new Promise<never>(() => {});
      }
      throw err;
    });
}

const lazyPages = Object.fromEntries(
  Object.entries(loaders).map(([name, load]) => [name, lazy(withReload(load))])
) as Record<Name, LazyExoticComponent<ComponentType>>;

export const Pages = { ...lazyPages, Dashboard, DailyEntry, PaymentSummary, ShiftClosing, TankManagement };

let prefetched = false;

/** Fetch every screen in the background once the app has nothing else to do. */
export function prefetchScreens() {
  if (prefetched) return;
  prefetched = true;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conn?.saveData) return; // the phone asked to save data: only fetch screens when opened

  const run = () => {
    for (const load of Object.values(loaders)) void load().catch(() => {});
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void })
    .requestIdleCallback;
  // Wait until the first screen has finished loading its data, then fetch the rest
  window.setTimeout(() => (idle ? idle(run, { timeout: 4000 }) : run()), 3000);
}
