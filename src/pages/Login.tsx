import { useState, type FormEvent } from "react";
import { Droplet } from "lucide-react";

import { useAuthStore } from "../store/authStore";

const inputClass =
  "w-full rounded-xl border border-border bg-bg px-4 py-3 text-text-primary placeholder:text-text-secondary focus:border-primary focus:outline-none disabled:opacity-50";

const buttonClass =
  "w-full rounded-xl bg-primary px-4 py-3 font-semibold text-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

interface FieldProps {
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  autoFocus?: boolean;
  disabled: boolean;
}

function Field({
  label,
  type = "text",
  value,
  onChange,
  autoComplete,
  autoFocus,
  disabled,
}: FieldProps) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-text-secondary">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        disabled={disabled}
        required
        className={inputClass}
      />
    </label>
  );
}

export default function Login() {
  const status = useAuthStore((s) => s.status);
  const serverError = useAuthStore((s) => s.error);
  const busy = useAuthStore((s) => s.busy);
  const init = useAuthStore((s) => s.init);
  const signIn = useAuthStore((s) => s.signIn);
  const createAdmin = useAuthStore((s) => s.createAdmin);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [localError, setLocalError] = useState("");

  const isSetup = status === "needs-setup";
  const error = localError || serverError;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError("");

    if (isSetup) {
      if (password.length < 8) {
        setLocalError("Password must be at least 8 characters.");
        return;
      }

      if (password !== confirm) {
        setLocalError("The two passwords do not match.");
        return;
      }

      void createAdmin(fullName.trim(), email.trim(), password);
      return;
    }

    void signIn(email.trim(), password);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4">
      <div className="w-full max-w-md space-y-6 rounded-2xl border border-border bg-surface p-8">

        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Droplet size={22} strokeWidth={2.5} />
          </div>

          <div>
            <p className="font-semibold leading-none text-text-primary">
              Fuel Station Manager
            </p>

            <p className="mt-1 text-xs leading-none text-text-secondary">
              {isSetup ? "First-time setup" : "Sign in to continue"}
            </p>
          </div>
        </div>

        {status === "offline" ? (

          <div className="space-y-4">

            <p role="alert" className="text-sm text-red-300">
              {serverError || "Cannot reach the server."}
            </p>

            <p className="text-sm text-text-secondary">
              Check this device's internet or Wi-Fi connection, then try again.
              If it keeps happening, the station's server may be switched off:
              tell your manager.
            </p>

            <button
              type="button"
              onClick={() => void init()}
              className={buttonClass}
            >
              Try again
            </button>

          </div>

        ) : (

          <form onSubmit={handleSubmit} className="space-y-4">

            {isSetup && (
              <p className="text-sm text-text-secondary">
                No users exist yet. Create the administrator account for this
                installation. You will use it to sign in from now on.
              </p>
            )}

            {isSetup && (
              <Field
                label="Full name"
                value={fullName}
                onChange={setFullName}
                autoComplete="name"
                autoFocus
                disabled={busy}
              />
            )}

            <Field
              label="Email"
              type="email"
              value={email}
              onChange={setEmail}
              autoComplete="username"
              autoFocus={!isSetup}
              disabled={busy}
            />

            <Field
              label="Password"
              type="password"
              value={password}
              onChange={setPassword}
              autoComplete={isSetup ? "new-password" : "current-password"}
              disabled={busy}
            />

            {isSetup && (
              <Field
                label="Confirm password"
                type="password"
                value={confirm}
                onChange={setConfirm}
                autoComplete="new-password"
                disabled={busy}
              />
            )}

            {error && (
              <p role="alert" className="text-sm text-red-300">
                {error}
              </p>
            )}

            <button type="submit" disabled={busy} className={buttonClass}>
              {busy
                ? "Please wait..."
                : isSetup
                  ? "Create administrator account"
                  : "Sign in"}
            </button>

          </form>

        )}

      </div>
    </div>
  );
}
