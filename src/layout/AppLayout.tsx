import { useEffect, type ReactNode } from "react";
import { Outlet } from "react-router-dom";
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

  // Ask the server who is signed in (and whether first-time setup is needed)
  useEffect(() => {
    void init();
  }, [init]);

  // Then load how this station is set up
  useEffect(() => {
    if (status === "signed-in" && !mustChangePassword) {
      void loadConfig();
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

      <Sidebar />

      <div className="app-column flex flex-1 flex-col">

        <Navbar />

        <main className="app-main flex-1 overflow-y-auto p-6">
          <Outlet />
        </main>

      </div>

    </div>
  );
}
