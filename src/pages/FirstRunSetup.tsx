import { Droplet, LogOut } from "lucide-react";

import StationSetupForm from "../components/settings/StationSetupForm";
import { useAuthStore } from "../store/authStore";

/** Shown instead of the app until the station has been set up. */
export default function FirstRunSetup() {
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const canSetUp = user?.role === "ADMIN" || user?.role === "MANAGER";

  return (
    <div className="min-h-screen bg-bg px-4 py-10">
      <div className="mx-auto max-w-5xl space-y-6">

        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Droplet size={22} strokeWidth={2.5} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-text-primary">Set up your station</h1>
              <p className="text-sm text-text-secondary">
                Do this once. You can change any of it later in Settings.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={signOut}
            className="flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm text-text-secondary hover:text-text-primary"
          >
            <LogOut size={16} /> Sign out
          </button>
        </header>

        {canSetUp ? (
          <StationSetupForm mode="first-run" />
        ) : (
          <p className="rounded-2xl border border-border bg-surface p-4 sm:p-6 text-text-secondary">
            This station has not been set up yet. Ask an administrator to sign in and
            finish the setup.
          </p>
        )}

      </div>
    </div>
  );
}
