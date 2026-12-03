import ChangePasswordForm from "../components/account/ChangePasswordForm";
import { useAuthStore } from "../store/authStore";
import { ROLE_ABOUT, ROLE_LABEL } from "../utils/roles";
import { useThemeStore, type ThemeChoice } from "../store/themeStore";

const THEMES: { id: ThemeChoice; label: string; about: string }[] = [
  { id: "light", label: "Light", about: "Dark text on a light background. Easier to read in daylight." },
  { id: "dark", label: "Dark", about: "Light text on a dark background. Easier on the eyes at night." },
  { id: "system", label: "Match this device", about: "Follows the light or dark setting of this computer or phone." },
];

export default function Account() {
  const user = useAuthStore((s) => s.user);
  const choice = useThemeStore((s) => s.choice);
  const setChoice = useThemeStore((s) => s.setChoice);
  if (!user) return null;

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-bold sm:text-3xl text-text-primary">My account</h1>

      <div className="space-y-1 rounded-2xl border border-border bg-surface p-4 sm:p-6">
        <p className="text-xl font-semibold text-text-primary">{user.fullName}</p>
        <p className="text-text-secondary">{user.email}</p>
        <p className="pt-2 text-sm text-text-primary">{ROLE_LABEL[user.role]}</p>
        <p className="text-sm text-text-secondary">{ROLE_ABOUT[user.role]}</p>
      </div>

      <div className="rounded-2xl border border-border bg-surface p-4 sm:p-6">
        <h2 className="text-lg font-semibold text-text-primary">Appearance</h2>
        <p className="mb-4 text-sm text-text-secondary">Saved on this device only, so each computer can have its own setting.</p>
        <div role="radiogroup" aria-label="Appearance" className="grid gap-3 sm:grid-cols-3">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={choice === t.id}
              onClick={() => setChoice(t.id)}
              className={`rounded-xl border p-3 text-left transition-colors ${
                choice === t.id ? "border-primary bg-primary/15" : "border-border bg-bg hover:border-text-secondary"
              }`}
            >
              <span className="block font-semibold text-text-primary">{t.label}</span>
              <span className="mt-1 block text-xs text-text-secondary">{t.about}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-surface p-4 sm:p-6">
        <h2 className="mb-4 text-lg font-semibold text-text-primary">Change password</h2>
        <ChangePasswordForm />
      </div>
    </div>
  );
}
