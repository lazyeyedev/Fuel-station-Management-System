import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, Plus } from "lucide-react";

import {
  createUser,
  getUsers,
  resetUserPassword,
  updateUser,
  type StaffUser,
  type UserRole,
} from "../api";
import { useAuthStore } from "../store/authStore";
import { ROLE_ABOUT, ROLE_LABEL, generateTemporaryPassword } from "../utils/roles";

const panel = "rounded-2xl bg-surface p-6";
const field = "w-full rounded-xl bg-bg p-3 text-white disabled:opacity-50";

interface Handover {
  name: string;
  email: string;
  password: string;
  reason: "created" | "reset";
}

/* ----- the add / edit form ----- */

function UserForm({
  initial,
  roles,
  isSelf,
  isNew,
  onSubmit,
  onCancel,
}: {
  initial: { fullName: string; email: string; role: UserRole; active: boolean };
  roles: UserRole[];
  isSelf: boolean;
  isNew: boolean;
  onSubmit: (v: { fullName: string; email: string; role: UserRole; active: boolean; password: string }) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [password, setPassword] = useState(() => (isNew ? generateTemporaryPassword() : ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setError("");
    if (!form.fullName.trim()) return setError("Enter the person's name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setError("Enter a valid email address.");
    if (isNew && password.length < 8) return setError("The temporary password must be at least 8 characters.");

    setBusy(true);
    try {
      await onSubmit({ ...form, fullName: form.fullName.trim(), email: form.email.trim(), password });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <label className="text-sm text-gray-400">
          Full name
          <input aria-label="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={`${field} mt-1`} disabled={busy} />
        </label>
        <label className="text-sm text-gray-400">
          Email (used to sign in)
          <input aria-label="Email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={`${field} mt-1`} disabled={busy} />
        </label>
        <label className="text-sm text-gray-400">
          Role
          <select
            aria-label="Role"
            value={form.role}
            onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
            className={`${field} mt-1`}
            disabled={busy || isSelf}
            title={isSelf ? "You cannot change your own role" : undefined}
          >
            {[...new Set([form.role, ...roles])].map((r) => (
              <option key={r} value={r}>{ROLE_LABEL[r]}</option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-gray-500">{ROLE_ABOUT[form.role]}</span>
        </label>

        {isNew ? (
          <label className="text-sm text-gray-400">
            Temporary password
            <div className="mt-1 flex gap-2">
              <input aria-label="Temporary password" value={password} onChange={(e) => setPassword(e.target.value)} className={`${field} font-mono`} disabled={busy} />
              <button type="button" onClick={() => setPassword(generateTemporaryPassword())} disabled={busy} className="shrink-0 rounded-xl border border-gray-600 px-3 text-sm text-gray-300 hover:text-white">
                New
              </button>
            </div>
            <span className="mt-1 block text-xs text-gray-500">They will choose their own the first time they sign in.</span>
          </label>
        ) : (
          <label className="flex items-center gap-2 self-center text-sm text-gray-300">
            <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} disabled={busy || isSelf} />
            Account is active (untick to stop them signing in)
          </label>
        )}
      </div>

      <div className="flex items-center justify-end gap-3">
        {error && <p role="alert" className="mr-auto text-sm text-red-300">{error}</p>}
        <button type="button" onClick={onCancel} disabled={busy} className="rounded-xl border border-gray-600 px-5 py-2.5 text-gray-300">
          Cancel
        </button>
        <button type="button" onClick={submit} disabled={busy} className="rounded-xl bg-green-600 px-6 py-2.5 font-semibold text-on-accent hover:bg-green-500 disabled:opacity-50">
          {busy ? "Saving..." : isNew ? "Create account" : "Save"}
        </button>
      </div>
    </div>
  );
}

/* ----- page ----- */

export default function Users() {
  const me = useAuthStore((s) => s.user);

  const [users, setUsers] = useState<StaffUser[] | null>(null);
  const [roles, setRoles] = useState<UserRole[]>([]);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [handover, setHandover] = useState<Handover | null>(null);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState("");

  const load = useCallback(() => {
    getUsers()
      .then((d) => {
        setUsers(d.users);
        setRoles(d.assignableRoles);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load accounts"));
  }, []);

  useEffect(load, [load]);

  const canManage = (u: StaffUser) => roles.includes(u.role);

  async function reset(u: StaffUser) {
    if (!window.confirm(`Give ${u.fullName} a new temporary password? They will be signed out everywhere.`)) return;
    setActionError("");
    const password = generateTemporaryPassword();
    try {
      await resetUserPassword(u.id, password);
      setHandover({ name: u.fullName, email: u.email, password, reason: "reset" });
      setCopied(false);
      load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not reset the password");
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Clipboard blocked: the password is on screen to write down
    }
  }

  if (error) {
    return <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">{error}</div>;
  }

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl text-white">Users</h1>
          <p className="text-gray-400">Who can sign in to this station, and what each person can do.</p>
        </div>
        {!adding && (
          <button
            type="button"
            onClick={() => { setAdding(true); setEditingId(null); setHandover(null); }}
            className="flex items-center gap-2 rounded-xl bg-green-600 px-5 py-2.5 font-semibold text-on-accent hover:bg-green-500"
          >
            <Plus size={18} /> Add user
          </button>
        )}
      </div>

      {handover && (
        <div role="status" className="space-y-3 rounded-2xl border border-green-500/40 bg-green-500/10 p-4 sm:p-6">
          <p className="font-semibold text-green-300">
            {handover.reason === "created" ? "Account created." : "Password reset."} Give {handover.name} these details:
          </p>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-white">
            <span>Email: <b>{handover.email}</b></span>
            <span>
              Temporary password: <b aria-label="Handover password" className="font-mono text-lg">{handover.password}</b>
            </span>
            <button type="button" onClick={() => copy(handover.password)} className="flex items-center gap-1 text-sm text-green-300 hover:underline">
              <Copy size={14} /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
          <p className="text-sm text-gray-300">
            They will be asked to choose their own password when they first sign in. This password is not shown again.
          </p>
        </div>
      )}

      {adding && (
        <div className={panel}>
          <h2 className="mb-4 text-xl font-bold text-white">New user</h2>
          <UserForm
            initial={{ fullName: "", email: "", role: roles.includes("SUPERVISOR") ? "SUPERVISOR" : roles[0], active: true }}
            roles={roles}
            isSelf={false}
            isNew
            onCancel={() => setAdding(false)}
            onSubmit={async (v) => {
              const created = await createUser({ fullName: v.fullName, email: v.email, role: v.role, password: v.password });
              setHandover({ name: created.fullName, email: created.email, password: v.password, reason: "created" });
              setCopied(false);
              setAdding(false);
              load();
            }}
          />
        </div>
      )}

      {actionError && <p role="alert" className="text-sm text-red-300">{actionError}</p>}

      <div className={panel}>
        {users === null ? (
          <p className="text-gray-400">Loading...</p>
        ) : (
          <table className="stack-table w-full text-sm">
            <thead>
              <tr className="border-b border-gray-700 text-left text-gray-400">
                <th className="py-2">Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last signed in</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) =>
                editingId === u.id ? (
                  <tr key={u.id} className="border-b border-gray-800">
                    <td colSpan={6} className="stack-full py-4">
                      <UserForm
                        initial={{ fullName: u.fullName, email: u.email, role: u.role, active: u.active }}
                        roles={roles}
                        isSelf={u.id === me?.id}
                        isNew={false}
                        onCancel={() => setEditingId(null)}
                        onSubmit={async (v) => {
                          await updateUser(u.id, { fullName: v.fullName, email: v.email, role: v.role, active: v.active });
                          setEditingId(null);
                          load();
                        }}
                      />
                    </td>
                  </tr>
                ) : (
                  <tr key={u.id} className={`border-b border-gray-800 ${u.active ? "text-gray-200" : "text-gray-500"}`}>
                    <td className="stack-full py-3">
                      {u.fullName}
                      {u.id === me?.id && <span className="ml-2 text-xs text-green-400">you</span>}
                    </td>
                    <td className="stack-full">{u.email}</td>
                    <td data-label="Role">{ROLE_LABEL[u.role]}</td>
                    <td data-label="Status">
                      {!u.active ? (
                        "Switched off"
                      ) : u.mustChangePassword ? (
                        <span className="text-yellow-400">Has not set a password yet</span>
                      ) : (
                        <span className="text-green-400">Active</span>
                      )}
                    </td>
                    <td data-label="Last signed in" className="stack-full">
                      {u.lastLoginAt
                        ? new Date(u.lastLoginAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
                        : "Never"}
                    </td>
                    <td className="stack-full stack-end whitespace-nowrap text-right">
                      {canManage(u) && (
                        <>
                          <button
                            type="button"
                            onClick={() => { setEditingId(u.id); setAdding(false); }}
                            aria-label={`Edit ${u.fullName}`}
                            className="rounded-lg border border-gray-600 px-3 py-1.5 text-xs text-gray-300 hover:text-white"
                          >
                            Edit
                          </button>
                          {u.id !== me?.id && u.active && (
                            <button
                              type="button"
                              onClick={() => reset(u)}
                              aria-label={`Reset password for ${u.fullName}`}
                              className="ml-2 inline-flex items-center gap-1 rounded-lg border border-gray-600 px-3 py-1.5 text-xs text-gray-300 hover:text-white"
                            >
                              <KeyRound size={12} /> Reset password
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        )}
      </div>

      <div className={`${panel} space-y-2`}>
        <h2 className="text-lg font-semibold text-white">What each role can do</h2>
        {(["ADMIN", "MANAGER", "SUPERVISOR", "ACCOUNTANT", "ATTENDANT"] as UserRole[]).map((r) => (
          <p key={r} className="text-sm text-gray-400">
            <span className="font-semibold text-gray-200">{ROLE_LABEL[r]}:</span> {ROLE_ABOUT[r]}
          </p>
        ))}
      </div>

    </div>
  );
}
