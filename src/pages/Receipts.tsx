import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Trash2 } from "lucide-react";

import { addDelivery, deleteDelivery, getDeliveries, type Delivery } from "../api";
import { useAuthStore } from "../store/authStore";
import { useConfigStore } from "../store/configStore";
import { currencySymbol, formatMoney, formatNumber } from "../utils/stationConfig";
import { localDateTimeString } from "../utils/dates";
import ShiftPicker, { NoShifts, useShiftSelection, withShift } from "../components/shift/ShiftPicker";

const STOCK_ROLES = ["ADMIN", "MANAGER", "SUPERVISOR"];
const field = "w-full rounded-xl bg-bg p-3 text-white disabled:opacity-50";

interface ItemRow {
  key: number;
  tankId: string;
  ordered: string;
  received: string;
  cost: string;
}

let rowKey = 0;
const emptyRow = (tankId = ""): ItemRow => ({ key: ++rowKey, tankId, ordered: "", received: "", cost: "" });

export default function Receipts() {
  const role = useAuthStore((s) => s.user?.role ?? "");
  const tanks = useConfigStore((s) => s.config?.tanks ?? []);
  const { shifts, selectedId, select, error: shiftsError } = useShiftSelection();

  const [deliveries, setDeliveries] = useState<Delivery[] | null>(null);
  const [loadError, setLoadError] = useState("");

  const [supplier, setSupplier] = useState("");
  const [waybill, setWaybill] = useState("");
  const [receivedAt, setReceivedAt] = useState(localDateTimeString());
  const [vehicle, setVehicle] = useState("");
  const [driver, setDriver] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState<ItemRow[]>(() => [emptyRow(tanks.length === 1 ? String(tanks[0].id) : "")]);

  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");

  useEffect(() => {
    if (selectedId === null) return;

    let cancelled = false;
    setDeliveries(null);

    getDeliveries(selectedId)
      .then((d) => !cancelled && setDeliveries(d))
      .catch((err) => !cancelled && setLoadError(err instanceof Error ? err.message : "Could not load"));

    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const shift = shifts?.find((s) => s.id === selectedId);
  const canEdit = shift?.status === "OPEN" && STOCK_ROLES.includes(role);
  const canDelete = shift?.status === "OPEN" && (role === "ADMIN" || role === "MANAGER");

  function updateItem(key: number, patch: Partial<ItemRow>) {
    setFormError("");
    setSavedMessage("");
    setItems((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function save() {
    if (selectedId === null) return;

    setFormError("");
    setSavedMessage("");

    if (!supplier.trim()) return setFormError("Enter the supplier.");
    if (!waybill.trim()) return setFormError("Enter the waybill number.");
    if (!receivedAt) return setFormError("Enter when the fuel arrived.");

    for (const [i, r] of items.entries()) {
      const label = `Line ${i + 1}`;
      if (!r.tankId) return setFormError(`${label}: choose the tank it went into.`);
      if (!(Number(r.received) > 0)) return setFormError(`${label}: enter the litres received.`);
      if (!(Number(r.ordered) >= 0) || !r.ordered.trim()) return setFormError(`${label}: enter the litres on the waybill.`);
      if (r.cost.trim() && !(Number(r.cost) >= 0)) return setFormError(`${label}: the cost must be a number.`);
    }

    if (new Set(items.map((r) => r.tankId)).size !== items.length) {
      return setFormError("Each tank can only appear once. Put the total for a tank on one line.");
    }

    setBusy(true);

    try {
      const d = await addDelivery(selectedId, {
        supplierName: supplier.trim(),
        waybillNumber: waybill.trim(),
        receivedAt,
        vehicleNumber: vehicle.trim(),
        driverName: driver.trim(),
        notes: notes.trim(),
        items: items.map((r) => ({
          tankId: Number(r.tankId),
          litresOrdered: Number(r.ordered),
          litresReceived: Number(r.received),
          costPerLitre: r.cost.trim() ? Number(r.cost) : 0,
        })),
      });

      setDeliveries(d);
      setWaybill("");
      setVehicle("");
      setDriver("");
      setNotes("");
      setItems([emptyRow(tanks.length === 1 ? String(tanks[0].id) : "")]);
      setSavedMessage("Delivery recorded.");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  async function remove(d: Delivery) {
    if (selectedId === null || !window.confirm(`Remove waybill ${d.waybillNumber}?`)) return;

    setBusy(true);
    setFormError("");

    try {
      setDeliveries(await deleteDelivery(selectedId, d.id));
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
  if (shifts.length === 0) return <NoShifts title="Fuel Receipt" />;

  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl text-white">Fuel Receipt</h1>
          <p className="text-gray-400">Record fuel delivered into the tanks during this shift.</p>
        </div>
        <ShiftPicker shifts={shifts} selectedId={selectedId} onSelect={select} />
      </div>

      {canEdit ? (
        <div className="space-y-6 rounded-2xl bg-surface p-4 sm:p-6">
          <div className="grid gap-6 md:grid-cols-3">
            <label className="text-gray-400">
              <span className="mb-2 block">Supplier</span>
              <input value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="e.g. depot name" className={field} disabled={busy} />
            </label>
            <label className="text-gray-400">
              <span className="mb-2 block">Waybill number</span>
              <input value={waybill} onChange={(e) => setWaybill(e.target.value)} className={field} disabled={busy} />
            </label>
            <label className="text-gray-400">
              <span className="mb-2 block">Received at</span>
              <input type="datetime-local" value={receivedAt} onChange={(e) => setReceivedAt(e.target.value)} className={field} disabled={busy} />
            </label>
            <label className="text-gray-400">
              <span className="mb-2 block">Tanker number (optional)</span>
              <input value={vehicle} onChange={(e) => setVehicle(e.target.value)} className={field} disabled={busy} />
            </label>
            <label className="text-gray-400">
              <span className="mb-2 block">Driver (optional)</span>
              <input value={driver} onChange={(e) => setDriver(e.target.value)} className={field} disabled={busy} />
            </label>
            <label className="text-gray-400">
              <span className="mb-2 block">Notes (optional)</span>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className={field} disabled={busy} />
            </label>
          </div>

          <div>
            <h2 className="mb-1 text-lg font-semibold text-white">Into which tanks</h2>
            <p className="mb-4 text-sm text-gray-400">
              "Received" is what the tank actually gained (dip after minus dip before). Any difference from the
              waybill is a short or over delivery.
            </p>

            <div className="space-y-3">
              {items.map((r, i) => {
                const short = r.ordered.trim() && r.received.trim() ? Number(r.received) - Number(r.ordered) : null;
                const line = Number(r.received || 0) * Number(r.cost || 0);

                return (
                  <div key={r.key} className="grid items-end gap-3 md:grid-cols-[1.4fr_1fr_1fr_1fr_1fr_40px]">
                    <label className="text-sm text-gray-400">
                      Tank
                      <select
                        aria-label={`Line ${i + 1} tank`}
                        value={r.tankId}
                        onChange={(e) => updateItem(r.key, { tankId: e.target.value })}
                        className={`${field} mt-1`}
                        disabled={busy}
                      >
                        <option value="">Choose tank</option>
                        {tanks.map((t) => (
                          <option key={t.id} value={String(t.id)}>
                            {t.name} ({t.fuelCode})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm text-gray-400">
                      On waybill (L)
                      <input aria-label={`Line ${i + 1} on waybill`} type="number"
                      inputMode="decimal" min="0" value={r.ordered} onChange={(e) => updateItem(r.key, { ordered: e.target.value })} className={`${field} mt-1`} disabled={busy} />
                    </label>
                    <label className="text-sm text-gray-400">
                      Received (L)
                      <input aria-label={`Line ${i + 1} received`} type="number"
                      inputMode="decimal" min="0" value={r.received} onChange={(e) => updateItem(r.key, { received: e.target.value })} className={`${field} mt-1`} disabled={busy} />
                    </label>
                    <label className="text-sm text-gray-400">
                      Cost / L ({currencySymbol()})
                      <input aria-label={`Line ${i + 1} cost`} type="number"
                      inputMode="decimal" min="0" value={r.cost} onChange={(e) => updateItem(r.key, { cost: e.target.value })} placeholder="optional" className={`${field} mt-1`} disabled={busy} />
                    </label>
                    <div className="pb-3 text-sm">
                      {short === null ? (
                        <span className="text-gray-500">—</span>
                      ) : (
                        <span className={Math.abs(short) < 0.0005 ? "text-green-400" : short < 0 ? "text-red-400" : "text-yellow-400"}>
                          {Math.abs(short) < 0.0005 ? "Exact" : short < 0 ? `Short ${formatNumber(-short)} L` : `Over ${formatNumber(short)} L`}
                        </span>
                      )}
                      {line > 0 && <p className="text-xs text-gray-500">{formatMoney(line)}</p>}
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove line ${i + 1}`}
                      onClick={() => setItems((rows) => rows.filter((x) => x.key !== r.key))}
                      disabled={busy || items.length === 1}
                      className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl border border-gray-700 text-gray-400 hover:text-red-400 disabled:opacity-30"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                );
              })}
            </div>

            {items.length < tanks.length && (
              <button
                type="button"
                onClick={() => setItems((rows) => [...rows, emptyRow()])}
                disabled={busy}
                className="mt-3 flex items-center gap-2 rounded-xl border border-dashed border-gray-700 px-4 py-2 text-sm text-gray-400 hover:border-green-500 hover:text-green-400"
              >
                <Plus size={16} /> Another tank from the same tanker
              </button>
            )}
          </div>

          <div className="flex items-center justify-end gap-4">
            {formError && <p role="alert" className="mr-auto text-sm text-red-300">{formError}</p>}
            {savedMessage && !formError && (
              <p role="status" className="mr-auto text-sm text-green-400">
                {savedMessage}{" "}
                <Link to={withShift("/tank-management", selectedId)} className="underline">See it in Tank Management</Link>
              </p>
            )}
            <button
              type="button"
              onClick={save}
              disabled={busy}
              className="rounded-xl bg-green-600 px-8 py-3 font-semibold text-on-accent hover:bg-green-500 disabled:opacity-50"
            >
              Save delivery
            </button>
          </div>
        </div>
      ) : (
        <p className="rounded-xl border border-gray-700 bg-surface p-4 text-sm text-gray-300">
          {shift?.status !== "OPEN"
            ? "This shift is closed. Its deliveries can no longer be changed."
            : "You can view deliveries. A supervisor or manager records them."}
        </p>
      )}

      <div className="space-y-4">
        <h2 className="text-xl font-bold text-white">Deliveries this shift</h2>

        {deliveries === null ? (
          <p className="text-gray-400">Loading...</p>
        ) : deliveries.length === 0 ? (
          <p className="text-gray-400">No deliveries recorded for this shift.</p>
        ) : (
          deliveries.map((d) => (
            <div key={d.id} className="rounded-2xl bg-surface p-4 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-lg font-semibold text-white">
                    {d.supplierName} · Waybill {d.waybillNumber}
                  </p>
                  <p className="text-sm text-gray-400">
                    {new Date(d.receivedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                    {d.vehicleNumber && ` · Tanker ${d.vehicleNumber}`}
                    {d.driverName && ` · ${d.driverName}`}
                    {d.recordedBy && ` · recorded by ${d.recordedBy}`}
                  </p>
                  {d.notes && <p className="mt-1 text-sm text-gray-400">{d.notes}</p>}
                </div>
                <div className="flex items-center gap-3">
                  {d.totalCost > 0 && <span className="font-bold text-white">{formatMoney(d.totalCost)}</span>}
                  {canDelete && (
                    <button
                      type="button"
                      aria-label={`Remove waybill ${d.waybillNumber}`}
                      onClick={() => remove(d)}
                      disabled={busy}
                      className="p-2 text-gray-400 hover:text-red-400"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </div>

              <table className="mt-4 w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-700 text-left text-gray-400">
                    <th className="py-2">Tank</th>
                    <th className="text-right">On waybill</th>
                    <th className="text-right">Received</th>
                    <th className="text-right">Short / over</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((i) => (
                    <tr key={i.tankId} className="border-b border-gray-800 text-gray-200">
                      <td className="py-2">{i.tankName}</td>
                      <td className="text-right">{i.litresOrdered === null ? "—" : `${formatNumber(i.litresOrdered)} L`}</td>
                      <td className="text-right">{formatNumber(i.litresReceived)} L</td>
                      <td
                        className={`text-right font-bold ${
                          i.shortage === null || Math.abs(i.shortage) < 0.0005
                            ? "text-green-400"
                            : i.shortage < 0
                              ? "text-red-400"
                              : "text-yellow-400"
                        }`}
                      >
                        {i.shortage === null ? "—" : `${formatNumber(i.shortage)} L`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))
        )}
      </div>

    </div>
  );
}
