import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";

import {
  EXPENSE_CATEGORIES,
  addShiftExpense,
  deleteShiftExpense,
  getReconciliation,
  type Reconciliation,
} from "../api";
import { useAuthStore } from "../store/authStore";
import { currencySymbol, formatMoney } from "../utils/stationConfig";
import ShiftPicker, { NoShifts, useShiftSelection } from "../components/shift/ShiftPicker";

const MONEY_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "ACCOUNTANT"];
const field = "w-full rounded-xl bg-bg p-3 text-white disabled:opacity-50";

export default function CashExpenses() {
  const role = useAuthStore((s) => s.user?.role ?? "");
  const { shifts, selectedId, select, error: shiftsError } = useShiftSelection();

  const [rec, setRec] = useState<Reconciliation | null>(null);
  const [loadError, setLoadError] = useState("");

  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paidFrom, setPaidFrom] = useState("office");
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [notes, setNotes] = useState("");

  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");

  useEffect(() => {
    if (selectedId === null) return;

    let cancelled = false;
    setRec(null);
    setPaidFrom("office");

    getReconciliation(selectedId)
      .then((r) => !cancelled && setRec(r))
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "Could not load"));

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const canEdit = rec?.shift.status === "OPEN" && MONEY_ROLES.includes(role);

  async function saveExpense() {
    if (!rec || selectedId === null) return;

    setFormError("");
    setSavedMessage("");

    if (!description.trim()) return setFormError("Enter what the money was spent on.");
    if (!(Number(amount) > 0)) return setFormError("Enter an amount above zero.");

    setBusy(true);

    try {
      const r = await addShiftExpense(selectedId, {
        description: description.trim(),
        amount: Number(amount),
        category,
        paidFrom: paidFrom === "office" ? "OFFICE_CASH" : "ATTENDANT_CASH",
        attendantId: paidFrom === "office" ? null : Number(paidFrom),
        notes: notes.trim(),
      });

      setRec(r);
      setDescription("");
      setAmount("");
      setNotes("");
      setSavedMessage("Expense saved.");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  async function removeExpense(id: number, label: string) {
    if (!rec || selectedId === null) return;
    if (!window.confirm(`Remove "${label}"?`)) return;

    setBusy(true);
    setFormError("");

    try {
      setRec(await deleteShiftExpense(selectedId, id));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not remove");
    } finally {
      setBusy(false);
    }
  }

  const error = shiftsError || loadError;

  if (error) {
    return <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">{error}</div>;
  }

  if (shifts === null) return <p className="py-12 text-center text-gray-400">Loading shifts...</p>;
  if (shifts.length === 0) return <NoShifts title="Cash Expenses" />;

  const total = rec ? rec.totals.attendantExpenses + rec.totals.officeExpenses : 0;

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl text-white">Cash Expenses</h1>
          <p className="text-gray-400">Cash paid out during the shift.</p>
        </div>
        <ShiftPicker shifts={shifts} selectedId={selectedId} onSelect={select} />
      </div>

      {!rec ? (
        <p className="py-12 text-center text-gray-400">Loading...</p>
      ) : (
        <>
          {canEdit ? (
            <div className="rounded-2xl bg-surface p-4 sm:p-6">
              <div className="grid gap-6 md:grid-cols-2">
                <label className="text-gray-400">
                  <span className="mb-2 block">Description</span>
                  <input
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g. Drinking water"
                    className={field}
                    disabled={busy}
                  />
                </label>

                <label className="text-gray-400">
                  <span className="mb-2 block">Amount ({currencySymbol()})</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className={field}
                    disabled={busy}
                  />
                </label>

                <label className="text-gray-400">
                  <span className="mb-2 block">Paid from</span>
                  <select value={paidFrom} onChange={(e) => setPaidFrom(e.target.value)} className={field} disabled={busy}>
                    <option value="office">Office cash</option>
                    {rec.attendants.map((a) => (
                      <option key={a.attendantId} value={String(a.attendantId)}>
                        {a.name}'s takings
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-gray-400">
                  <span className="mb-2 block">Category</span>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} className={field} disabled={busy}>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
              </div>

              {paidFrom !== "office" && (
                <p className="mt-4 text-sm text-gray-400">
                  Paid out of the attendant's takings: it counts towards what they have accounted for.
                </p>
              )}

              <label className="mt-6 block text-gray-400">
                <span className="mb-2 block">Notes</span>
                <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={field} disabled={busy} />
              </label>

              <div className="mt-6 flex items-center justify-end gap-4">
                {formError && <p role="alert" className="mr-auto text-sm text-red-300">{formError}</p>}
                {savedMessage && !formError && <p role="status" className="mr-auto text-sm text-green-400">{savedMessage}</p>}
                <button
                  type="button"
                  onClick={saveExpense}
                  disabled={busy}
                  className="rounded-xl bg-green-600 px-8 py-3 font-semibold text-on-accent hover:bg-green-500 disabled:opacity-50"
                >
                  Save Expense
                </button>
              </div>
            </div>
          ) : (
            <p className="rounded-xl border border-gray-700 bg-surface p-4 text-sm text-gray-300">
              {rec.shift.status !== "OPEN"
                ? "This shift is closed. Its expenses can no longer be changed."
                : "You can view expenses. A supervisor, accountant or manager records them."}
            </p>
          )}

          <div className="rounded-2xl bg-surface p-4 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-xl font-bold text-white">Expenses this shift</h2>
              <h2 className="font-bold text-green-400">Total: {formatMoney(total)}</h2>
            </div>

            {rec.expenses.length === 0 ? (
              <p className="text-gray-400">No expenses recorded.</p>
            ) : (
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-700 text-left text-gray-400">
                    <th className="py-2">Time</th>
                    <th>Description</th>
                    <th>Paid from</th>
                    <th>Category</th>
                    <th>Approved by</th>
                    <th className="text-right">Amount</th>
                    {canEdit && <th></th>}
                  </tr>
                </thead>
                <tbody>
                  {rec.expenses.map((e) => (
                    <tr key={e.id} className="border-b border-gray-800 text-gray-200">
                      <td className="py-3">{new Date(e.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>
                      <td>{e.description}</td>
                      <td>{e.paidFrom === "OFFICE_CASH" ? "Office cash" : e.attendantName}</td>
                      <td>{e.category}</td>
                      <td>{e.approvedBy ?? "—"}</td>
                      <td className="text-right font-bold text-yellow-400">{formatMoney(e.amount)}</td>
                      {canEdit && (
                        <td className="text-right">
                          <button
                            type="button"
                            onClick={() => removeExpense(e.id, e.description)}
                            disabled={busy}
                            aria-label={`Remove ${e.description}`}
                            className="p-2 text-gray-400 hover:text-red-400"
                          >
                            <Trash2 size={16} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}

    </div>
  );
}
