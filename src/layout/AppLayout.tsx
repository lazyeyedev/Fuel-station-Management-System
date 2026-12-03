import { Suspense, useEffect, useState, type ReactNode } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { prefetchScreens } from "../routes/pages";
import { getToken } from "../api";
import Sidebar from "./Sidebar";
import Navbar from "./Navbar";
import Login from "../pages/Login";
import FirstRunSetup from "../pages/FirstRunSetup";
import ForcedPasswordChange from "../pages/ForcedPasswordChange";
import { useStationStore } from "../store/stationStore";
import { useAuthStore } from "../store/authStore";
import { useConfigStore } from "../store/configStore";
import { useDailyStore } from "../store/dailyStore";

function FullScreenMessage({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4 text-text-secondary">
      {children}
    </div>
  );
}

export default function AppLayout() {
  const status = useAuthStore((s) => s.status);
  const mustChangePassword = useAuthStore((s) => s.user?.mustChangePassword ?? false);
  const init = useAuthStore((s) => s.init);

  const config = useConfigStore((s) => s.config);
  const configStatus = useConfigStore((s) => s.status);
  const configError = useConfigStore((s) => s.error);
  const loadConfig = useConfigStore((s) => s.load);

  const loadAttendants = useStationStore((s) => s.loadAttendants);
  const loadLatestOpenShift = useDailyStore((s) => s.loadLatestOpenShift);

  const stationId = config?.station?.id;

  // Phones and tablets: the menu slides in and closes after choosing a page
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMenuOpen(false), [location.pathname]);

  // Once signed in and showing, fetch the other screens in the background
  useEffect(() => {
    if (status === "signed-in") prefetchScreens();
  }, [status]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  // Ask the server who is signed in (and whether first-time setup is needed)
  useEffect(() => {
    void init();
    // Signed in on this device already: ask for the station setup at the same
    // time as "who am I", instead of after it
    if (getToken()) void loadConfig();
  }, [init, loadConfig]);

  // Then load how this station is set up
  useEffect(() => {
    if (status === "signed-in" && !mustChangePassword) {
      const current = useConfigStore.getState().status;
      if (current !== "ready" && current !== "loading") void loadConfig();
    }
  }, [status, mustChangePassword, loadConfig]);

  // Shared data, once we know which station it is for
  useEffect(() => {
    if (status === "signed-in" && !mustChangePassword && stationId) {
      void loadAttendants(stationId);
      void loadLatestOpenShift(stationId);
    }
  }, [status, mustChangePassword, stationId, loadAttendants, loadLatestOpenShift]);

  if (status === "checking") {
    return <FullScreenMessage>Loading...</FullScreenMessage>;
  }

  if (status !== "signed-in") {
    return <Login />;
  }

  if (mustChangePassword) {
    return <ForcedPasswordChange />;
  }

  if (!config) {
    return (
      <FullScreenMessage>
        {configStatus === "error" ? (
          <div className="space-y-4 text-center">
            <p className="text-red-300">{configError}</p>
            <button
              type="button"
              onClick={() => void loadConfig()}
              className="rounded-xl bg-primary px-6 py-2.5 font-semibold text-ink"
            >
              Try again
            </button>
          </div>
        ) : (
          "Loading station..."
        )}
      </FullScreenMessage>
    );
  }

  if (!config.setupComplete) {
    return <FirstRunSetup />;
  }

  return (
    <div className="app-shell flex min-h-screen bg-bg">

      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} />

      <div className="app-column flex min-w-0 flex-1 flex-col">

        <Navbar menuOpen={menuOpen} onMenu={() => setMenuOpen(true)} />

        <main className="app-main min-w-0 flex-1 p-3 pb-10 sm:p-6">
          <Suspense fallback={<ScreenLoading />}>
            <Outlet />
          </Suspense>
        </main>

      </div>

    </div>
  );
}

/** Shown for the moment a screen takes to download the first time */
function ScreenLoading() {
  return (
    <div role="status" aria-label="Loading screen" className="animate-pulse space-y-4">
      <div className="h-8 w-48 rounded-lg bg-gray-800" />
      <div className="h-4 w-72 max-w-full rounded bg-gray-800" />
      <div className="h-40 rounded-2xl bg-surface" />
      <div className="h-40 rounded-2xl bg-surface" />
    </div>
  );
}
