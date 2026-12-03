import StationSetupForm from "../components/settings/StationSetupForm";
import { useAuthStore } from "../store/authStore";

export default function Settings() {
  const role = useAuthStore((s) => s.user?.role);
  const canEdit = role === "ADMIN" || role === "MANAGER";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl text-text-primary">Station settings</h1>
        <p className="mt-1 text-text-secondary">
          Fuels, prices, tanks, pumps and nozzles for this station.
        </p>
      </div>

      {!canEdit && (
        <p className="rounded-xl border border-border bg-surface p-4 text-sm text-text-secondary">
          You can view these settings. Only an administrator or manager can change them.
        </p>
      )}

      <StationSetupForm mode="settings" readOnly={!canEdit} />
    </div>
  );
}
