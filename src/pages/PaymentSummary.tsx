import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { getReconciliation, saveShiftPayments, type Reconciliation } from "../api";
import { useAuthStore } from "../store/authStore";
import ShiftPicker, { NoShifts, useShiftSelection, withShift } from "../components/shift/ShiftPicker";
import AttendantCard, { type MoneyInput } from "../components/payments/AttendantCard";
import CreditSalesPanel from "../components/payments/CreditSalesPanel";
import PaymentTotals from "../components/payments/PaymentTotals";

const MONEY_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR", "ACCOUNTANT"];

const asText = (n: number) => (n ? String(n) : "");

function inputsFor(rec: Reconciliation): Record<number, MoneyInput> {
  return Object.fromEntries(
    rec.attendants.map((a) => [
      a.attendantId,
      {
        cash: a.paymentsEntered ? String(a.payments.cash) : "",
        momo: asText(a.payments.momo),
        card: asText(a.payments.card),
        coupon: asText(a.payments.coupon),
        credit: asText(a.payments.credit),
      },
    ])
  );
}

export default function PaymentSummary() {
  const role = useAuthStore((s) => s.user?.role ?? "");
  const { shifts, selectedId, select, error: shiftsError } = useShiftSelection();

  const [rec, setRec] = useState<Reconciliation | null>(null);
  const [inputs, setInputs] = useState<Record<number, MoneyInput>>({});
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (selectedId === null) return;

    let cancelled = false;
    setRec(null);
    setSaveError("");
    setSaved(false);

    getReconciliation(selectedId)
      .then((r) => {
        if (cancelled) return;
        setRec(r);
        setInputs(inputsFor(r));
      })
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "Could not load"));

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const canEdit = rec?.shift.status === "OPEN" && MONEY_ROLES.includes(role);
  const isManager = role === "ADMIN" || role === "MANAGER";

  // A credit sale was added or removed: refresh each attendant's credit
  // without throwing away amounts typed but not yet saved
  async function refreshCredit() {
    if (selectedId === null) return;
    try {
      const r = await getReconciliation(selectedId);
      setRec(r);
      setInputs((current) =>
        Object.fromEntries(
          r.attendants.map((a) => [
            a.attendantId,
            { ...(current[a.attendantId] ?? inputsFor(r)[a.attendantId]), credit: asText(a.payments.credit) },
          ])
        )
      );
    } catch {
      // The next save will show any problem
    }
  }

  const totals = useMemo(() => {
    const t = { expected: 0, cash: 0, momo: 0, card: 0, coupon: 0, credit: 0, paidOut: 0 };
    rec?.attendants.forEach((a) => {
      const v = inputs[a.attendantId];
      t.expected += a.expected;
      t.paidOut += a.attendantExpenses;
      if (!v) return;
      t.cash += Number(v.cash || 0);
      t.momo += Number(v.momo || 0);
      t.card += Number(v.card || 0);
      t.coupon += Number(v.coupon || 0);
      t.credit += Number(v.credit || 0);
    });
    return t;
  }, [rec, inputs]);

  function update(attendantId: number, field: keyof MoneyInput, value: string) {
    setSaved(false);
    setSaveError("");
    setInputs((current) => ({ ...current, [attendantId]: { ...current[attendantId], [field]: value } }));
  }

  async function handleSave() {
    if (!rec || selectedId === null) return;

    const payments = [];

    for (const a of rec.attendants) {
      const v = inputs[a.attendantId];
      const values = {
        cash: Number(v.cash || 0),
        momo: Number(v.momo || 0),
        card: Number(v.card || 0),
        coupon: Number(v.coupon || 0),
        credit: Number(v.credit || 0),
      };

      if (Object.values(values).some((n) => !Number.isFinite(n) || n < 0)) {
        setSaveError(`${a.name}: amounts must be numbers of zero or more.`);
        return;
      }

      payments.push({ attendantId: a.attendantId, ...values });
    }

    setSaving(true);
    setSaveError("");

    try {
      const r = await saveShiftPayments(selectedId, payments);
      setRec(r);
      setInputs(inputsFor(r));
      setSaved(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  const error = shiftsError || loadError;

  if (error) {
    return <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">{error}</div>;
  }

  if (shifts === null) return <p className="py-12 text-center text-gray-400">Loading shifts...</p>;
  if (shifts.length === 0) return <NoShifts title="Attendant Reconciliation" />;

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl text-white">Attendant Reconciliation</h1>
          <p className="text-gray-400">Enter what each attendant handed in, by payment type.</p>
        </div>
        <ShiftPicker shifts={shifts} selectedId={selectedId} onSelect={select} />
      </div>

      {!rec ? (
        <p className="py-12 text-center text-gray-400">Loading...</p>
      ) : (
        <>
          {rec.shift.status !== "OPEN" && (
            <p className="rounded-xl border border-gray-700 bg-surface p-4 text-sm text-gray-300">
              This shift is closed. The figures below are final.
            </p>
          )}

          {rec.readings.entered < rec.readings.assigned && (
            <p className="text-sm text-yellow-400">
              {rec.readings.assigned - rec.readings.entered} nozzle reading
              {rec.readings.assigned - rec.readings.entered === 1 ? " is" : "s are"} still missing, so the
              amounts due are not complete.{" "}
              <Link to={withShift("/daily-entry", selectedId)} className="underline">
                Go to Daily Entry
              </Link>
            </p>
          )}

          <CreditSalesPanel
            key={rec.shift.id}
            shiftId={rec.shift.id}
            attendants={rec.attendants}
            canEdit={canEdit}
            canApproveOverLimit={isManager}
            canDelete={rec.shift.status === "OPEN" && isManager}
            onChanged={refreshCredit}
          />

          <div className="space-y-6">
            {rec.attendants.map((a) => (
              <AttendantCard
                key={a.attendantId}
                attendant={a}
                values={inputs[a.attendantId]}
                onChange={(field, value) => update(a.attendantId, field, value)}
                disabled={!canEdit}
              />
            ))}
          </div>

          <PaymentTotals
            expected={totals.expected}
            cashSubmitted={totals.cash}
            momo={totals.momo}
            card={totals.card}
            coupon={totals.coupon}
            credit={totals.credit}
            cashTaken={totals.paidOut}
          />

          {canEdit && (
            <div className="sticky bottom-0 flex items-center justify-end gap-4 border-t border-gray-800 bg-bg/95 py-4 backdrop-blur">
              {saveError && <p role="alert" className="mr-auto text-sm text-red-300">{saveError}</p>}
              {saved && !saveError && (
                <p role="status" className="mr-auto text-sm text-green-400">
                  Saved.{" "}
                  <Link to={withShift("/shift-closing", selectedId)} className="underline">
                    Go to Shift Closing
                  </Link>
                </p>
              )}
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="rounded-xl bg-green-600 px-8 py-3 font-semibold text-on-accent hover:bg-green-500 disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save Payment Summary"}
              </button>
            </div>
          )}
        </>
      )}

    </div>
  );
}
