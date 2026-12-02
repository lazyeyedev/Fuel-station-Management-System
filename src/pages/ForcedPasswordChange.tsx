import { KeyRound, LogOut } from "lucide-react";

import ChangePasswordForm from "../components/account/ChangePasswordForm";
import { useAuthStore } from "../store/authStore";

/** Shown instead of the app while someone is still on a temporary password */
export default function ForcedPasswordChange() {
  const user = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-border bg-surface p-8">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <KeyRound size={22} />
          </div>
          <div>
            <p className="font-semibold text-text-primary">Welcome, {user?.fullName}</p>
            <p className="text-sm text-text-secondary">Choose your own password to continue.</p>
          </div>
        </div>

        <p className="text-sm text-text-secondary">
          You signed in with a temporary password. Enter it as your current password, then choose one only you know.
        </p>

        <ChangePasswordForm />

        <button type="button" onClick={signOut} className="flex items-center gap-2 text-sm text-text-secondary hover:text-text-primary">
          <LogOut size={16} /> Sign out
        </button>
      </div>
    </div>
  );
}
