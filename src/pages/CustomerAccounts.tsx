import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import {
  createCustomer,
  deleteCustomerPayment,
  getCustomerStatement,
  getCustomers,
  getShifts,
  receiveCustomerPayment,
  updateCustomer,
  type Customer,
  type CustomerInput,
  type CustomerPaymentMethod,
  type CustomerStatement,
  type Shift,
} from "../api";
import { currentStationId } from "../store/configStore";
import { useAuthStore } from "../store/authStore";
import { currencySymbol, formatMoney } from "../utils/stationConfig";
import { shiftLabel } from "../utils/dates";

const panel = "rounded-2xl bg-surface p-6";
const field = "w-full rounded-xl bg-bg p-3 text-white disabled:opacity-50";

const METHODS: [CustomerPaymentMethod, string][] = [
  ["CASH", "Cash"],
  ["MOMO", "Mobile money"],
  ["CARD", "Card"],
  ["BANK_TRANSFER", "Bank transfer"],
];

const emptyForm = { name: "", code: "", phone: "", limit: "", active: true };

/* =========================
   ADD / EDIT A CUSTOMER
========================= */

function CustomerForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  showActive,
}: {
  initial: typeof emptyForm;
  submitLabel: string;
  onSubmit: (input: CustomerInput) => Promise<void>;
  onCancel: () => void;
  showActive: boolean;
}) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setError("");
    if (!form.name.trim()) return setError("Enter the customer's name.");
    if (!(Number(form.limit) > 0)) return setError("Enter a credit limit above zero.");

    setBusy(true);
    try {
      await onSubmit({
        name: form.name.trim(),
        code: form.code.trim(),
        phone: form.phone.trim(),
        creditLimit: Number(form.limit),
        active: form.active,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <label className="text-sm text-gray-400">
          Name
          <input aria-label="Customer name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`${field} mt-1`} disabled={busy} />
        </label>
        <label className="text-sm text-gray-400">
          Code (optional)
          <input aria-label="Customer code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder="e.g. TRN" className={`${field} mt-1`} disabled={busy} />
        </label>
        <label className="text-sm text-gray-400">
          Phone (optional)
          <input aria-label="Customer phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={`${field} mt-1`} disabled={busy} />
        </label>
        <label className="text-sm text-gray-400">
          Credit limit ({currencySymbol()})
          <input aria-label="Credit limit" type="number"
          inputMode="decimal" min="0" value={form.limit} onChange={(e) => setForm({ ...form, limit: e.target.value })} className={`${field} mt-1`} disabled={busy} />
        </label>
      </div>

      {showActive && (
        <label className="flex items-center gap-2 text-sm text-gray-300">
          <input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} disabled={busy} />
          Can buy on credit (untick to stop new credit sales)
        </label>
      )}

      <div className="flex items-center justify-end gap-3">
        {error && <p role="alert" className="mr-auto text-sm text-red-300">{error}</p>}
        <button type="button" onClick={onCancel} disabled={busy} className="rounded-xl border border-gray-600 px-5 py-2.5 text-gray-300">
          Cancel
        </button>
        <button type="button" onClick={submit} disabled={busy} className="rounded-xl bg-green-600 px-6 py-2.5 font-semibold text-on-accent hover:bg-green-500 disabled:opacity-50">
          {busy ? "Saving..." : submitLabel}
        </button>
      </div>
    </div>
  );
}

/* =========================
   PAGE
========================= */

export default function CustomerAccounts() {
  const role = useAuthStore((s) => s.user?.role ?? "");
  const managesAccounts = role === "ADMIN" || role === "MANAGER" || role === "ACCOUNTANT";
  const takesMoney = managesAccounts || role === "SUPERVISOR";
  const canDeletePayments = role === "ADMIN" || role === "MANAGER";

  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [openShifts, setOpenShifts] = useState<Shift[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  // ?customer=12 (from search or an alert) opens that customer's statement
  const [searchParams] = useSearchParams();
  const wanted = Number(searchParams.get("customer")) || null;
  const [selectedId, setSelectedId] = useState<number | null>(wanted);
  useEffect(() => {
    if (wanted) {
      setAdding(false);
      setSelectedId(wanted);
    }
  }, [wanted]);

  const [statement, setStatement] = useState<CustomerStatement | null>(null);
  const [editing, setEditing] = useState(false);

  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState<CustomerPaymentMethod>("CASH");
  const [payRef, setPayRef] = useState("");
  const [payShift, setPayShift] = useState("");
  const [busy, setBusy] = useState(false);
  const [payError, setPayError] = useState("");
  const [payDone, setPayDone] = useState("");

  const loadCustomers = useCallback(() => {
    getCustomers(currentStationId())
      .then(setCustomers)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load customers"));
  }, []);

  useEffect(() => {
    loadCustomers();
    getShifts(currentStationId())
      .then((s) => {
        const open = s.filter((x) => x.status === "OPEN");
        setOpenShifts(open);
        if (open[0]) setPayShift(String(open[0].id));
      })
      .catch(() => {});
  }, [loadCustomers]);

  useEffect(() => {
    if (selectedId === null) return setStatement(null);

    let cancelled = false;
    setStatement(null);
    setEditing(false);
    setPayError("");
    setPayDone("");

    getCustomerStatement(selectedId)
      .then((s) => !cancelled && setStatement(s))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "Could not load the statement"));

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (customers ?? []).filter(
      (c) => !term || c.name.toLowerCase().includes(term) || c.code.toLowerCase().includes(term) || c.phone.includes(term)
    );
  }, [customers, search]);

  const totalOwed = (customers ?? []).reduce((sum, c) => sum + Math.max(c.balance, 0), 0);
  const overLimit = (customers ?? []).filter((c) => c.overLimit).length;

  function afterChange(s: CustomerStatement) {
    setStatement(s);
    setSelectedId(s.customer.id);
    loadCustomers();
  }

  async function receivePayment() {
    if (!statement) return;
    setPayError("");
    setPayDone("");

    const amount = Number(payAmount);
    if (!(amount > 0)) return setPayError("Enter the amount paid.");
    if (payMethod === "CASH" && !payShift) {
      return setPayError("Cash goes into a shift's cash box, and no shift is open. Open a shift first.");
    }

    setBusy(true);
    try {
      afterChange(
        await receiveCustomerPayment(statement.customer.id, {
          amount,
          method: payMethod,
          reference: payRef.trim(),
          shiftId: payShift ? Number(payShift) : null,
        })
      );
      setPayAmount("");
      setPayRef("");
      setPayDone(`Payment of ${formatMoney(amount)} recorded.`);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Could not record the payment");
    } finally {
      setBusy(false);
    }
  }

  async function removePayment(paymentId: number) {
    if (!statement || !window.confirm("Remove this payment? The customer will owe it again.")) return;
    setBusy(true);
    setPayError("");
    try {
      afterChange(await deleteCustomerPayment(statement.customer.id, paymentId));
    } catch (err) {
      setPayError(err instanceof Error ? err.message : "Could not remove the payment");
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">{error}</div>;
  }

  const c = statement?.customer;

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl text-white">Customer Accounts</h1>
          <p className="text-gray-400">Customers who buy fuel on credit and pay later.</p>
        </div>
        {managesAccounts && !adding && (
          <button
            type="button"
            onClick={() => { setAdding(true); setSelectedId(null); }}
            className="flex items-center gap-2 rounded-xl bg-green-600 px-5 py-2.5 font-semibold text-on-accent hover:bg-green-500"
          >
            <Plus size={18} /> Add customer
          </button>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className={panel}>
          <p className="text-sm text-gray-400">Owed to the station</p>
          <p className="mt-1 text-2xl font-bold text-yellow-400">{formatMoney(totalOwed)}</p>
        </div>
        <div className={panel}>
          <p className="text-sm text-gray-400">Over their credit limit</p>
          <p className={`mt-1 text-2xl font-bold ${overLimit ? "text-red-400" : "text-green-400"}`}>{overLimit}</p>
        </div>
        <div className={panel}>
          <p className="text-sm text-gray-400">Active customers</p>
          <p className="mt-1 text-2xl font-bold text-white">{(customers ?? []).filter((x) => x.active).length}</p>
        </div>
      </div>

      {adding && (
        <div className={panel}>
          <h2 className="mb-4 text-xl font-bold text-white">New customer</h2>
          <CustomerForm
            initial={emptyForm}
            submitLabel="Add customer"
            showActive={false}
            onCancel={() => setAdding(false)}
            onSubmit={async (input) => {
              afterChange(await createCustomer(currentStationId(), input));
              setAdding(false);
            }}
          />
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_1.3fr]">

        <div className={`${panel} space-y-4`}>
          <input
            aria-label="Search customers"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, code or phone"
            className={field}
          />

          {customers === null ? (
            <p className="text-gray-400">Loading...</p>
          ) : visible.length === 0 ? (
            <p className="text-gray-400">{customers.length === 0 ? "No customers yet." : "No customer matches."}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-700 text-left text-gray-400">
                  <th className="py-2">Customer</th>
                  <th className="text-right">Limit</th>
                  <th className="text-right">Owes</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((x) => (
                  <tr
                    key={x.id}
                    onClick={() => { setAdding(false); setSelectedId(x.id); }}
                    className={`cursor-pointer border-b border-gray-800 hover:bg-white/5 ${selectedId === x.id ? "bg-white/5" : ""}`}
                  >
                    <td className="py-3">
                      <button type="button" className="text-left text-white hover:underline">
                        {x.name}
                      </button>
                      <p className="text-xs text-gray-500">
                        {[x.code, x.phone].filter(Boolean).join(" · ")}
                        {!x.active && <span className="text-gray-400"> · switched off</span>}
                      </p>
                    </td>
                    <td className="whitespace-nowrap pl-3 text-right text-gray-300">{formatMoney(x.creditLimit)}</td>
                    <td className={`whitespace-nowrap pl-3 text-right font-bold ${x.overLimit ? "text-red-400" : x.balance > 0 ? "text-yellow-400" : "text-green-400"}`}>
                      {formatMoney(x.balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="space-y-6">
          {selectedId === null ? (
            <p className={`${panel} text-gray-400`}>Choose a customer to see their statement and record payments.</p>
          ) : !statement || !c ? (
            <p className={`${panel} text-gray-400`}>Loading...</p>
          ) : (
            <>
              <div className={panel}>
                {editing ? (
                  <>
                    <h2 className="mb-4 text-xl font-bold text-white">Edit {c.name}</h2>
                    <CustomerForm
                      initial={{ name: c.name, code: c.code, phone: c.phone, limit: String(c.creditLimit), active: c.active }}
                      submitLabel="Save"
                      showActive
                      onCancel={() => setEditing(false)}
                      onSubmit={async (input) => {
                        afterChange(await updateCustomer(c.id, input));
                        setEditing(false);
                      }}
                    />
                  </>
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="text-2xl font-bold text-white">{c.name}</h2>
                      <p className="text-sm text-gray-400">
                        {[c.code, c.phone].filter(Boolean).join(" · ") || "No code or phone"}
                        {!c.active && " · switched off"}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm text-gray-400">Owes</p>
                      <p className={`text-2xl font-bold ${c.overLimit ? "text-red-400" : "text-yellow-400"}`}>{formatMoney(c.balance)}</p>
                      <p className="text-sm text-gray-400">
                        Limit {formatMoney(c.creditLimit)} ·{" "}
                        {c.available >= 0 ? `${formatMoney(c.available)} available` : `${formatMoney(-c.available)} over`}
                      </p>
                    </div>
                    {managesAccounts && (
                      <button type="button" onClick={() => setEditing(true)} className="rounded-xl border border-gray-600 px-4 py-2 text-sm text-gray-300 hover:text-white">
                        Edit
                      </button>
                    )}
                  </div>
                )}
              </div>

              {takesMoney && c.balance > 0 && (
                <div className={`${panel} space-y-4`}>
                  <h2 className="text-xl font-bold text-white">Receive a payment</h2>
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="text-sm text-gray-400">
                      Amount ({currencySymbol()})
                      <input aria-label="Payment amount" type="number"
                      inputMode="decimal" min="0" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder={String(c.balance)} className={`${field} mt-1`} disabled={busy} />
                    </label>
                    <label className="text-sm text-gray-400">
                      Paid by
                      <select aria-label="Payment method" value={payMethod} onChange={(e) => setPayMethod(e.target.value as CustomerPaymentMethod)} className={`${field} mt-1`} disabled={busy}>
                        {METHODS.map(([value, label]) => (
                          <option key={value} value={value}>{label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm text-gray-400">
                      Reference (optional)
                      <input aria-label="Payment reference" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="receipt, MoMo or transfer ID" className={`${field} mt-1`} disabled={busy} />
                    </label>
                    <label className="text-sm text-gray-400">
                      Shift
                      <select aria-label="Payment shift" value={payShift} onChange={(e) => setPayShift(e.target.value)} className={`${field} mt-1`} disabled={busy}>
                        {payMethod !== "CASH" && <option value="">Not tied to a shift</option>}
                        {openShifts.map((s) => (
                          <option key={s.id} value={String(s.id)}>
                            {shiftLabel({ shiftDate: s.shift_date, shiftType: s.shift_type, status: s.status })}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {payMethod === "CASH" && (
                    <p className="text-xs text-gray-500">Cash is added to that shift's cash box at closing.</p>
                  )}
                  <div className="flex items-center justify-end gap-3">
                    {payError && <p role="alert" className="mr-auto text-sm text-red-300">{payError}</p>}
                    {payDone && !payError && <p role="status" className="mr-auto text-sm text-green-400">{payDone}</p>}
                    <button type="button" onClick={receivePayment} disabled={busy} className="rounded-xl bg-green-600 px-6 py-2.5 font-semibold text-on-accent hover:bg-green-500 disabled:opacity-50">
                      Record payment
                    </button>
                  </div>
                </div>
              )}

              {payDone && c.balance <= 0 && (
                <p role="status" className="text-sm text-green-400">{payDone} The account is fully paid.</p>
              )}

              <div className={panel}>
                <h2 className="mb-4 text-xl font-bold text-white">Statement</h2>
                {statement.entries.length === 0 ? (
                  <p className="text-gray-400">No credit sales or payments yet.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-700 text-left text-gray-400">
                        <th className="py-2">Date</th>
                        <th>Details</th>
                        <th className="text-right">Charged</th>
                        <th className="text-right">Paid</th>
                        <th className="text-right">Balance</th>
                        {canDeletePayments && <th></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {statement.entries.map((e) => (
                        <tr key={`${e.kind}-${e.id}`} className="border-b border-gray-800 align-top text-gray-200">
                          <td className="whitespace-nowrap py-2 pr-3">
                            {new Date(e.at).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}
                          </td>
                          <td className="pr-3">{e.description}</td>
                          <td className="whitespace-nowrap pl-3 text-right">{e.charge ? formatMoney(e.charge) : ""}</td>
                          <td className="whitespace-nowrap pl-3 text-right text-green-400">{e.payment ? formatMoney(e.payment) : ""}</td>
                          <td className="whitespace-nowrap pl-3 text-right font-semibold">{formatMoney(e.balance)}</td>
                          {canDeletePayments && (
                            <td className="text-right">
                              {e.kind === "PAYMENT" && e.editable && (
                                <button type="button" aria-label="Remove payment" onClick={() => removePayment(e.id)} disabled={busy} className="p-1 text-gray-400 hover:text-red-400">
                                  <Trash2 size={14} />
                                </button>
                              )}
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

      </div>
    </div>
  );
}
