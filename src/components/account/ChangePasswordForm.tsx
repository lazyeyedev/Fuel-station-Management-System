import { useState, type FormEvent } from "react";

import { changeOwnPassword } from "../../api";
import { useAuthStore } from "../../store/authStore";

const field =
  "w-full rounded-xl border border-border bg-bg px-4 py-3 text-text-primary focus:border-primary focus:outline-none disabled:opacity-50";

export default function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const setSession = useAuthStore((s) => s.setSession);

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setDone(false);

    if (next.length < 8) return setError("The new password must be at least 8 characters.");
    if (next !== confirm) return setError("The two new passwords do not match.");

    setBusy(true);
    try {
      const { token, user } = await changeOwnPassword(current, next);
      setSession(token, user);
      setCurrent("");
      setNext("");
      setConfirm("");
      setDone(true);
      onDone?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the password");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-text-secondary">Current password</span>
        <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={field} disabled={busy} required />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-text-secondary">New password</span>
        <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={field} disabled={busy} required />
      </label>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium text-text-secondary">New password again</span>
        <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} disabled={busy} required />
      </label>

      <p className="text-xs text-text-secondary">
        At least 8 characters. Changing it signs you out on every other computer.
      </p>

      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {done && <p role="status" className="text-sm text-primary">Password changed.</p>}

      <button
        type="submit"
        disabled={busy}
        className="w-full rounded-xl bg-primary px-4 py-3 font-semibold text-ink hover:opacity-90 disabled:opacity-50"
      >
        {busy ? "Saving..." : "Change password"}
      </button>
    </form>
  );
}
