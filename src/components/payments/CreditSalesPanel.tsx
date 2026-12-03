import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Trash2 } from "lucide-react";

import {
  ApiError,
  addCreditSale,
  deleteCreditSale,
  getCreditSales,
  getCustomers,
  type AttendantReconciliation,
  type CreditSale,
  type Customer,
} from "../../api";
import { currentStationId, useConfigStore } from "../../store/configStore";
import { formatMoney, formatNumber } from "../../utils/stationConfig";

const field = "w-full rounded-xl bg-bg p-3 text-white disabled:opacity-50";

interface Props {
  shiftId: number;
  attendants: AttendantReconciliation[];
  canEdit: boolean;
  canApproveOverLimit: boolean;
  canDelete: boolean;
  /** Called after a sale is added or removed, so attendant credit can refresh */
  onChanged: () => void;
}

export default function CreditSalesPanel({
  shiftId,
  attendants,
  canEdit,
  canApproveOverLimit,
  canDelete,
  onChanged,
}: Props) {
  const fuels = useConfigStore((s) => s.config?.fuelTypes ?? []);

  const [sales, setSales] = useState<CreditSale[] | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);

  const [customerId, setCustomerId] = useState("");
  const [attendantId, setAttendantId] = useState(attendants.length === 1 ? String(attendants[0].attendantId) : "");
  const [fuelCode, setFuelCode] = useState(fuels[0]?.code ?? "");
  const [litres, setLitres] = useState("");
  const [vehicle, setVehicle] = useState("");
  const [slip, setSlip] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setSales(null);

    getCreditSales(shiftId)
      .then((s) => !cancelled && setSales(s))
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : "Could not load"));

    getCustomers(currentStationId())
      .then((c) => !cancelled && setCustomers(c.filter((x) => x.active)))
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [shiftId]);

  const price = fuels.find((f) => f.code === fuelCode)?.price ?? 0;
  const amount = Number(litres || 0) * price;
  const customer = customers.find((c) => String(c.id) === customerId);
  const total = (sales ?? []).reduce((sum, s) => sum + s.amount, 0);

  async function save(allowOverLimit = false) {
    setError("");

    if (!customerId) return setError("Choose the customer.");
    if (!attendantId) return setError("Choose the attendant who served them.");
    if (!(Number(litres) > 0)) return setError("Enter the litres.");

    setBusy(true);

    try {
      const updated = await addCreditSale(shiftId, {
        customerId: Number(customerId),
        attendantId: Number(attendantId),
        fuelCode,
        litres: Number(litres),
        vehicleNumber: vehicle.trim(),
        slipNumber: slip.trim(),
        allowOverLimit,
      });

      setSales(updated);
      setLitres("");
      setVehicle("");
      setSlip("");
      getCustomers(currentStationId()).then((c) => setCustomers(c.filter((x) => x.active))).catch(() => {});
      onChanged();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save";

      if (err instanceof ApiError && err.status === 409 && canApproveOverLimit && !allowOverLimit) {
        setBusy(false);
        if (window.confirm(message)) await save(true);
        return;
      }

      setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(sale: CreditSale) {
    if (!window.confirm(`Remove the credit sale to ${sale.customerName} (${formatMoney(sale.amount)})?`)) return;

    setBusy(true);
    setError("");

    try {
      setSales(await deleteCreditSale(shiftId, sale.id));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 rounded-2xl bg-surface p-4 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold text-white">Credit sales this shift</h2>
        <p className="font-semibold text-yellow-400">Total: {formatMoney(total)}</p>
      </div>

      {canEdit && (
        <>
          {customers.length === 0 ? (
            <p className="text-sm text-gray-400">
              No account customers yet. Add them in{" "}
              <Link to="/customer-accounts" className="text-green-400 underline">Customer Accounts</Link>.
            </p>
          ) : (
            <div className="grid items-end gap-3 md:grid-cols-3 xl:grid-cols-[1.5fr_1.2fr_1fr_0.8fr_1fr_1fr_auto]">
              <label className="text-sm text-gray-400">
                Customer
                <select aria-label="Credit customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={`${field} mt-1`} disabled={busy}>
                  <option value="">Choose customer</option>
                  {customers.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name}{c.code ? ` (${c.code})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-gray-400">
                Served by
                <select aria-label="Credit attendant" value={attendantId} onChange={(e) => setAttendantId(e.target.value)} className={`${field} mt-1`} disabled={busy}>
                  <option value="">Choose attendant</option>
                  {attendants.map((a) => (
                    <option key={a.attendantId} value={String(a.attendantId)}>{a.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-gray-400">
                Fuel
                <select aria-label="Credit fuel" value={fuelCode} onChange={(e) => setFuelCode(e.target.value)} className={`${field} mt-1`} disabled={busy}>
                  {fuels.map((f) => (
                    <option key={f.code} value={f.code}>{f.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm text-gray-400">
                Litres
                <input aria-label="Credit litres" type="number"
                inputMode="decimal" min="0" value={litres} onChange={(e) => setLitres(e.target.value)} className={`${field} mt-1`} disabled={busy} />
              </label>
              <label className="text-sm text-gray-400">
                Vehicle
                <input aria-label="Credit vehicle" value={vehicle} onChange={(e) => setVehicle(e.target.value)} className={`${field} mt-1`} disabled={busy} />
              </label>
              <label className="text-sm text-gray-400">
                Slip number
                <input aria-label="Credit slip" value={slip} onChange={(e) => setSlip(e.target.value)} className={`${field} mt-1`} disabled={busy} />
              </label>
              <button
                type="button"
                onClick={() => save()}
                disabled={busy}
                className="rounded-xl bg-green-600 px-5 py-3 font-semibold text-on-accent hover:bg-green-500 disabled:opacity-50"
              >
                Add
              </button>
            </div>
          )}

          {customer && (
            <p className="text-sm text-gray-400">
              {customer.name} owes {formatMoney(customer.balance)} of a {formatMoney(customer.creditLimit)} limit
              {amount > 0 && <> · this sale: {formatMoney(amount)}</>}
              {amount > 0 && customer.balance + amount > customer.creditLimit && (
                <span className="text-red-400"> · over the limit</span>
              )}
            </p>
          )}
        </>
      )}

      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}

      {sales === null ? (
        <p className="text-gray-400">Loading...</p>
      ) : sales.length === 0 ? (
        <p className="text-gray-400">No credit sales recorded.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-700 text-left text-gray-400">
              <th className="py-2">Customer</th>
              <th>Served by</th>
              <th>Fuel</th>
              <th className="text-right">Litres</th>
              <th>Vehicle / slip</th>
              <th className="text-right">Amount</th>
              {canDelete && <th></th>}
            </tr>
          </thead>
          <tbody>
            {sales.map((s) => (
              <tr key={s.id} className="border-b border-gray-800 text-gray-200">
                <td className="py-2">
                  {s.customerName}
                  {s.overLimitApprovedBy && (
                    <span className="ml-2 text-xs text-red-400">over limit, approved by {s.overLimitApprovedBy}</span>
                  )}
                </td>
                <td>{s.attendantName ?? "—"}</td>
                <td>{s.fuelName}</td>
                <td className="text-right">{formatNumber(s.litres)}</td>
                <td>{[s.vehicleNumber, s.slipNumber].filter(Boolean).join(" · ") || "—"}</td>
                <td className="text-right font-bold text-yellow-400">{formatMoney(s.amount)}</td>
                {canDelete && (
                  <td className="text-right">
                    <button
                      type="button"
                      aria-label={`Remove credit sale to ${s.customerName}`}
                      onClick={() => remove(s)}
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
    </div>
  );
}
