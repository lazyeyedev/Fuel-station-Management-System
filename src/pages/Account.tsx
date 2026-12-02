import ChangePasswordForm from "../components/account/ChangePasswordForm";
import { useAuthStore } from "../store/authStore";
import { ROLE_ABOUT, ROLE_LABEL } from "../utils/roles";

export default function Account() {
  const user = useAuthStore((s) => s.user);
  if (!user) return null;

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-3xl font-bold text-text-primary">My account</h1>

      <div className="space-y-1 rounded-2xl border border-border bg-surface p-6">
        <p className="text-xl font-semibold text-text-primary">{user.fullName}</p>
        <p className="text-text-secondary">{user.email}</p>
        <p className="pt-2 text-sm text-text-primary">{ROLE_LABEL[user.role]}</p>
        <p className="text-sm text-text-secondary">{ROLE_ABOUT[user.role]}</p>
      </div>

      <div className="rounded-2xl border border-border bg-surface p-6">
        <h2 className="mb-4 text-lg font-semibold text-text-primary">Change password</h2>
        <ChangePasswordForm />
      </div>
    </div>
  );
}
