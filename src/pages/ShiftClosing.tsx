import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Circle, Trash2 } from "lucide-react";

import {
  addBankDeposit,
  closeShift,
  deleteBankDeposit,
  getReconciliation,
  reopenShift,
  type Reconciliation,
} from "../api";
import { useAuthStore } from "../store/authStore";
import { currencySymbol, formatMoney } from "../utils/stationConfig";
import { localDateString } from "../utils/dates";
import ShiftPicker, { NoShifts, useShiftSelection, withShift } from "../components/shift/ShiftPicker";

const panel = "rounded-2xl bg-surface p-6";
const field = "w-full rounded-xl bg-bg p-3 text-white disabled:opacity-50";

function tone(value: number) {
  if (Math.abs(value) < 0.005) return "text-green-400";
  return value < 0 ? "text-red-500" : "text-yellow-400";
}

function Row({ label, value, large, colored }: { label: ReactNode; value: number; large?: boolean; colored?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-gray-400">{label}</span>
      <span className={`font-bold ${large ? "text-2xl" : ""} ${colored ? tone(value) : "text-white"}`}>
        {formatMoney(value)}
      </span>
    </div>
  );
}

function Step({ done, children }: { done: boolean; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      {done ? (
        <CheckCircle2 size={20} className="mt-0.5 shrink-0 text-green-500" />
      ) : (
        <Circle size={20} className="mt-0.5 shrink-0 text-gray-500" />
      )}
      <span className={done ? "text-gray-300" : "text-white"}>{children}</span>
    </li>
  );
}

export default function ShiftClosing() {
  const role = useAuthStore((s) => s.user?.role ?? "");
  const { shifts, selectedId, select, error: shiftsError, refreshShifts } = useShiftSelection();

  const [rec, setRec] = useState<Reconciliation | null>(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const [cashCounted, setCashCounted] = useState("");
  const [notes, setNotes] = useState("");

  const [deposit, setDeposit] = useState({ date: localDateString(), amount: "", bank: "", slip: "" });

  useEffect(() => {
    if (selectedId === null) return;

    let cancelled = false;
    setRec(null);
    setActionError("");
    setCashCounted("");
    setNotes("");

    getReconciliation(selectedId)
      .then((r) => !cancelled && setRec(r))
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "Could not load"));

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  async function act(work: () => Promise<Reconciliation>, after?: () => void) {
    setBusy(true);
    setActionError("");

    try {
      setRec(await work());
      after?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const error = shiftsError || loadError;

  if (error) {
    return <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">{error}</div>;
  }

  if (shifts === null) return <p className="py-12 text-center text-gray-400">Loading shifts...</p>;
  if (shifts.length === 0) return <NoShifts title="Shift Closing" />;

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl text-white">Shift Closing</h1>
        <p className="text-gray-400">Check the money, count the cash, and close the shift.</p>
      </div>
      <ShiftPicker shifts={shifts} selectedId={selectedId} onSelect={select} />
    </div>
  );

  if (!rec || selectedId === null) {
    return (
      <div className="space-y-6">
        {header}
        <p className="py-12 text-center text-gray-400">Loading...</p>
      </div>
    );
  }

  const t = rec.totals;
  const isOpen = rec.shift.status === "OPEN";
  const canClose = role === "ADMIN" || role === "MANAGER";
  const canDeposit = role === "ADMIN" || role === "MANAGER" || role === "ACCOUNTANT";

  const readingsDone = rec.readings.entered >= rec.readings.assigned && rec.readings.assigned > 0;
  const missingPayments = rec.attendants.filter((a) => !a.paymentsEntered);
  const paymentsDone = missingPayments.length === 0;
  const counted = cashCounted.trim() === "" ? null : Number(cashCounted);
  const cashDifference = counted === null ? null : counted - t.expectedCash;
  const readyToClose = readingsDone && paymentsDone && counted !== null && counted >= 0;

  const deposited = rec.deposits.reduce((sum, d) => sum + d.amount, 0);
  const toBank = rec.closing ? rec.closing.cashCounted - deposited : 0;

  function handleClose() {
    if (counted === null || !window.confirm("Close this shift? Its readings and money will be locked.")) return;
    void act(() => closeShift(selectedId!, counted, notes.trim()), refreshShifts);
  }

  function handleReopen() {
    if (!window.confirm("Reopen this shift? The closing figures will be cleared and it can be edited again.")) return;
    void act(() => reopenShift(selectedId!), refreshShifts);
  }

  function handleDeposit() {
    const amount = Number(deposit.amount);

    if (!(amount > 0)) return setActionError("Enter the amount deposited.");
    if (!deposit.bank.trim()) return setActionError("Enter the bank.");
    if (!deposit.slip.trim()) return setActionError("Enter the deposit slip number.");

    void act(
      () =>
        addBankDeposit(selectedId!, {
          depositDate: deposit.date,
          amount,
          bankName: deposit.bank.trim(),
          slipNumber: deposit.slip.trim(),
        }),
      () => setDeposit((d) => ({ ...d, amount: "", slip: "" }))
    );
  }

  return (
    <div className="space-y-6">

      {header}

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">
          {actionError}
        </div>
      )}

      {isOpen ? (
        <div className={panel}>
          <h2 className="mb-4 text-xl font-bold text-white">Before closing</h2>
          <ul className="space-y-3">
            <Step done={readingsDone}>
              Closing readings for every nozzle ({rec.readings.entered} of {rec.readings.assigned}).{" "}
              {!readingsDone && (
                <Link to={withShift("/daily-entry", selectedId)} className="text-green-400 underline">
                  Daily Entry
                </Link>
              )}
            </Step>
            <Step done={paymentsDone}>
              What every attendant handed in
              {!paymentsDone && <> (still missing: {missingPayments.map((a) => a.name).join(", ")})</>}.{" "}
              {!paymentsDone && (
                <Link to={withShift("/payments", selectedId)} className="text-green-400 underline">
                  Payment Summary
                </Link>
              )}
            </Step>
            <Step done={counted !== null}>Count the cash in the box and enter it below.</Step>
          </ul>
        </div>
      ) : (
        rec.closing && (
          <p className="rounded-xl border border-green-500/30 bg-green-500/10 p-4 text-green-300">
            Closed by {rec.closing.closedBy ?? "unknown"} on {new Date(rec.closing.closedAt).toLocaleString()}.
            {rec.closing.notes && <> Note: {rec.closing.notes}</>}
          </p>
        )
      )}

      <div className="grid gap-6 xl:grid-cols-2">

        <div className={`${panel} space-y-4`}>
          <h2 className="text-xl font-bold text-white">Sales and payments</h2>
          <Row label="Pump sales (expected)" value={t.expected} />
          <Row label="Cash handed in" value={t.cash} />
          <Row label="Mobile money" value={t.momo} />
          <Row label="Card" value={t.card} />
          <Row label="Coupons" value={t.coupon} />
          <Row label="Credit sales to account customers" value={t.credit} />
          <Row label="Paid out by attendants" value={t.attendantExpenses} />
          <hr className="border-gray-700" />
          <Row label="Attendants short (-) or over (+)" value={t.variance} large colored />
        </div>

        <div className={`${panel} space-y-4`}>
          <h2 className="text-xl font-bold text-white">Cash box</h2>
          <Row label="Cash handed in by attendants" value={t.cash} />
          <Row label="Account customers paid in cash" value={t.customerCash} />
          <Row label="Less office expenses" value={-t.officeExpenses} />
          <hr className="border-gray-700" />
          <Row label="Cash that should be in the box" value={t.expectedCash} large />

          {isOpen ? (
            <>
              <label className="block text-gray-400">
                <span className="mb-2 block">Cash counted ({currencySymbol()})</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={cashCounted}
                  onChange={(e) => setCashCounted(e.target.value)}
                  disabled={!canClose || busy}
                  className={`${field} text-xl`}
                />
              </label>
              {cashDifference !== null && <Row label="Difference" value={cashDifference} large colored />}
            </>
          ) : (
            rec.closing && (
              <>
                <Row label="Cash counted" value={rec.closing.cashCounted} />
                <Row label="Difference" value={rec.closing.cashDifference} large colored />
              </>
            )
          )}
        </div>

      </div>

      <div className={panel}>
        <h2 className="mb-4 text-xl font-bold text-white">By attendant</h2>
        <table className="stack-table stack-3 w-full">
          <thead>
            <tr className="border-b border-gray-700 text-left text-gray-400">
              <th className="py-2">Attendant</th>
              <th className="text-right">Should have</th>
              <th className="text-right">Accounted for</th>
              <th className="text-right">Short / over</th>
            </tr>
          </thead>
          <tbody>
            {rec.attendants.map((a) => (
              <tr key={a.attendantId} className="border-b border-gray-800 text-gray-200">
                <td className="stack-full py-3">{a.name}</td>
                <td data-label="Should have" className="text-right">{formatMoney(a.expected)}</td>
                <td data-label="Accounted for" className="text-right">{a.paymentsEntered ? formatMoney(a.accounted) : "—"}</td>
                <td data-label="Short / over" className={`text-right font-bold ${a.paymentsEntered ? tone(a.variance) : "text-gray-500"}`}>
                  {a.paymentsEntered ? formatMoney(a.variance) : "Not entered"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {isOpen && canClose && (
        <div className={`${panel} space-y-4`}>
          <label className="block text-gray-400">
            <span className="mb-2 block">Closing note (optional)</span>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={field} disabled={busy} />
          </label>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleClose}
              disabled={!readyToClose || busy}
              className="rounded-xl bg-green-600 px-8 py-4 font-bold text-on-accent hover:bg-green-500 disabled:cursor-not-allowed disabled:bg-gray-600"
            >
              {busy ? "Closing..." : "Close Shift"}
            </button>
          </div>
        </div>
      )}

      {isOpen && !canClose && (
        <p className="text-sm text-gray-400">A manager or administrator closes the shift.</p>
      )}

      {!isOpen && (
        <div className={`${panel} space-y-4`}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-bold text-white">Bank deposits</h2>
            <p className={`font-semibold ${Math.abs(toBank) < 0.005 ? "text-green-400" : "text-yellow-400"}`}>
              {Math.abs(toBank) < 0.005
                ? "All counted cash has been banked"
                : toBank > 0
                  ? `Still to bank: ${formatMoney(toBank)}`
                  : `Banked ${formatMoney(-toBank)} more than was counted`}
            </p>
          </div>

          {rec.deposits.length > 0 && (
            <table className="stack-table w-full">
              <thead>
                <tr className="border-b border-gray-700 text-left text-gray-400">
                  <th className="py-2">Date</th>
                  <th>Bank</th>
                  <th>Slip</th>
                  <th>Recorded by</th>
                  <th className="text-right">Amount</th>
                  {canClose && <th></th>}
                </tr>
              </thead>
              <tbody>
                {rec.deposits.map((d) => (
                  <tr key={d.id} className="border-b border-gray-800 text-gray-200">
                    <td data-label="Date" className="py-3">{d.depositDate}</td>
                    <td data-label="Bank">{d.bankName}</td>
                    <td data-label="Slip">{d.slipNumber}</td>
                    <td data-label="Recorded by">{d.recordedBy ?? "—"}</td>
                    <td data-label="Amount" className="text-right font-bold">{formatMoney(d.amount)}</td>
                    {canClose && (
                      <td className="stack-end text-right">
                        <button
                          type="button"
                          aria-label={`Remove deposit ${d.slipNumber}`}
                          onClick={() =>
                            window.confirm(`Remove deposit slip ${d.slipNumber}?`) &&
                            void act(() => deleteBankDeposit(selectedId, d.id))
                          }
                          disabled={busy}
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

          {canDeposit && (
            <div className="grid items-end gap-3 md:grid-cols-[150px_1fr_1fr_1fr_auto]">
              <label className="text-sm text-gray-400">
                Date
                <input type="date" value={deposit.date} onChange={(e) => setDeposit({ ...deposit, date: e.target.value })} className={`${field} mt-1`} />
              </label>
              <label className="text-sm text-gray-400">
                Amount ({currencySymbol()})
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={deposit.amount}
                  placeholder={toBank > 0 ? String(Math.round(toBank * 100) / 100) : ""}
                  onChange={(e) => setDeposit({ ...deposit, amount: e.target.value })}
                  className={`${field} mt-1`}
                />
              </label>
              <label className="text-sm text-gray-400">
                Bank
                <input value={deposit.bank} onChange={(e) => setDeposit({ ...deposit, bank: e.target.value })} className={`${field} mt-1`} />
              </label>
              <label className="text-sm text-gray-400">
                Slip number
                <input value={deposit.slip} onChange={(e) => setDeposit({ ...deposit, slip: e.target.value })} className={`${field} mt-1`} />
              </label>
              <button
                type="button"
                onClick={handleDeposit}
                disabled={busy}
                className="rounded-xl bg-green-600 px-6 py-3 font-semibold text-on-accent hover:bg-green-500 disabled:opacity-50"
              >
                Record deposit
              </button>
            </div>
          )}
        </div>
      )}

      {!isOpen && role === "ADMIN" && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleReopen}
            disabled={busy}
            className="rounded-xl border border-gray-600 px-6 py-3 text-gray-300 hover:border-red-400 hover:text-red-300"
          >
            Reopen shift
          </button>
        </div>
      )}

    </div>
  );
}
