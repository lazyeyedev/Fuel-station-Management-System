import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";

import type { StationConfig, StationConfigPayload } from "../../api";
import { useConfigStore } from "../../store/configStore";
import { CURRENCY_CODES, symbolFor } from "../../utils/stationConfig";

/* =========================
   FORM STATE
========================= */

let keySeq = 0;
const newKey = () => `row-${++keySeq}`;

interface StationRow {
  name: string;
  brandName: string;
  location: string;
  phone: string;
  currency: string;
}

interface FuelRow {
  key: string;
  code: string;
  name: string;
  price: string;
  /** Already in the database: its code is its identity, so it is locked */
  saved: boolean;
}

interface TankRow {
  key: string;
  number: number;
  name: string;
  fuelCode: string;
  capacity: string;
  low: string;
  warn: string;
}

interface NozzleRow {
  key: string;
  number: number;
  name: string;
  fuelCode: string;
  tankNumber: string;
}

interface PumpRow {
  key: string;
  number: number;
  name: string;
  nozzles: NozzleRow[];
}

const nextNumber = (items: { number: number }[]) =>
  items.reduce((max, i) => Math.max(max, i.number), 0) + 1;

/** The only tank holding this fuel, if there is exactly one */
function onlyTankFor(fuelCode: string, tanks: TankRow[]): string {
  const matches = tanks.filter((t) => t.fuelCode === fuelCode);
  return matches.length === 1 ? String(matches[0].number) : "";
}

function initialState(config: StationConfig | null) {
  const station: StationRow = {
    name: config?.station?.name ?? "",
    brandName: config?.station?.brandName ?? "",
    location: config?.station?.location ?? "",
    phone: config?.station?.phone ?? "",
    currency: config?.station?.currency ?? "GHS",
  };

  const fuels: FuelRow[] = config?.fuelTypes.length
    ? config.fuelTypes.map((f) => ({
        key: newKey(),
        code: f.code,
        name: f.name,
        price: f.price > 0 ? String(f.price) : "",
        saved: true,
      }))
    : [
        { key: newKey(), code: "PMS", name: "Super", price: "", saved: false },
        { key: newKey(), code: "AGO", name: "Diesel", price: "", saved: false },
      ];

  const tanks: TankRow[] = config?.tanks.length
    ? config.tanks.map((t) => ({
        key: newKey(),
        number: t.number,
        name: t.name,
        fuelCode: t.fuelCode,
        capacity: String(t.capacityLitres),
        low: String(t.lowLevelPct),
        warn: String(t.warningLevelPct),
      }))
    : [
        { key: newKey(), number: 1, name: "Super Tank", fuelCode: "PMS", capacity: "", low: "25", warn: "40" },
        { key: newKey(), number: 2, name: "Diesel Tank", fuelCode: "AGO", capacity: "", low: "25", warn: "40" },
      ];

  const pumps: PumpRow[] = config?.pumps.length
    ? config.pumps.map((p) => ({
        key: newKey(),
        number: p.number,
        name: p.name,
        nozzles: p.nozzles.map((n) => ({
          key: newKey(),
          number: n.number,
          name: n.name ?? "",
          fuelCode: n.fuelCode,
          // Older setups had no tank per nozzle: pre-fill it when the answer is obvious
          tankNumber:
            n.tankNumber !== null
              ? String(n.tankNumber)
              : onlyTankFor(n.fuelCode, tanks),
        })),
      }))
    : [
        {
          key: newKey(),
          number: 1,
          name: "Pump 1",
          nozzles: [
            { key: newKey(), number: 1, name: "", fuelCode: "PMS", tankNumber: "1" },
            { key: newKey(), number: 2, name: "", fuelCode: "AGO", tankNumber: "2" },
          ],
        },
      ];

  return { station, fuels, tanks, pumps };
}

function defaultNozzleName(
  pump: PumpRow,
  nozzle: NozzleRow,
  fuels: FuelRow[]
): string {
  const fuelName =
    fuels.find((f) => f.code === nozzle.fuelCode)?.name || nozzle.fuelCode || "Nozzle";
  const sameFuel = pump.nozzles.filter((n) => n.fuelCode === nozzle.fuelCode);
  const suffix =
    sameFuel.length > 1 ? ` ${sameFuel.findIndex((n) => n.key === nozzle.key) + 1}` : "";

  return `${pump.name || `Pump ${pump.number}`} - ${fuelName}${suffix}`;
}

/* =========================
   SMALL PIECES
========================= */

const input =
  "w-full rounded-xl border border-border bg-bg px-3 py-2.5 text-sm text-text-primary placeholder:text-text-secondary focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-60";

const iconButton =
  "flex h-10 w-10 shrink-0 items-center justify-center justify-self-end rounded-xl border border-border bg-bg text-text-secondary transition-colors hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-30";

const addButton =
  "flex items-center gap-2 rounded-xl border border-dashed border-border px-4 py-2.5 text-sm font-medium text-text-secondary transition-colors hover:border-primary hover:text-primary disabled:opacity-50";

function Section({
  step,
  title,
  hint,
  children,
}: {
  step: number;
  title: string;
  hint: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-4 rounded-2xl border border-border bg-surface p-4 sm:p-6">
      <div>
        <h2 className="text-lg font-semibold text-text-primary">
          <span className="mr-2 text-primary">{step}.</span>
          {title}
        </h2>
        <p className="mt-1 text-sm text-text-secondary">{hint}</p>
      </div>
      {children}
    </section>
  );
}

function Label({ children }: { children: ReactNode }) {
  return (
    <span className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-text-secondary">
      {children}
    </span>
  );
}

/* =========================
   FORM
========================= */

interface Props {
  mode: "first-run" | "settings";
  readOnly?: boolean;
}

export default function StationSetupForm({ mode, readOnly = false }: Props) {
  const config = useConfigStore((s) => s.config);
  const saveConfig = useConfigStore((s) => s.save);
  const saving = useConfigStore((s) => s.saving);
  const serverError = useConfigStore((s) => s.error);

  const [initial] = useState(() => initialState(config));
  const [station, setStation] = useState(initial.station);
  const [fuels, setFuels] = useState(initial.fuels);
  const [tanks, setTanks] = useState(initial.tanks);
  const [pumps, setPumps] = useState(initial.pumps);

  const [localError, setLocalError] = useState("");
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  const disabled = readOnly || saving;
  const symbol = symbolFor(station.currency.toUpperCase());
  const error = localError || serverError;

  function touched() {
    setSavedAt(null);
    setLocalError("");
  }

  /* ----- fuels ----- */

  function updateFuel(key: string, patch: Partial<FuelRow>) {
    touched();
    setFuels((rows) => rows.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  }

  function removeFuel(key: string) {
    touched();
    const code = fuels.find((f) => f.key === key)?.code;
    setFuels((rows) => rows.filter((f) => f.key !== key));
    // Anything that used this fuel now has to be told what it holds
    setTanks((rows) => rows.map((t) => (t.fuelCode === code ? { ...t, fuelCode: "" } : t)));
    setPumps((rows) =>
      rows.map((p) => ({
        ...p,
        nozzles: p.nozzles.map((n) =>
          n.fuelCode === code ? { ...n, fuelCode: "", tankNumber: "" } : n
        ),
      }))
    );
  }

  /* ----- tanks ----- */

  function updateTank(key: string, patch: Partial<TankRow>) {
    touched();
    setTanks((rows) => rows.map((t) => (t.key === key ? { ...t, ...patch } : t)));
  }

  function addTank() {
    touched();
    setTanks((rows) => [
      ...rows,
      {
        key: newKey(),
        number: nextNumber(rows),
        name: `Tank ${nextNumber(rows)}`,
        fuelCode: fuels[0]?.code ?? "",
        capacity: "",
        low: "25",
        warn: "40",
      },
    ]);
  }

  function removeTank(key: string) {
    touched();
    const number = String(tanks.find((t) => t.key === key)?.number);
    setTanks((rows) => rows.filter((t) => t.key !== key));
    setPumps((rows) =>
      rows.map((p) => ({
        ...p,
        nozzles: p.nozzles.map((n) => (n.tankNumber === number ? { ...n, tankNumber: "" } : n)),
      }))
    );
  }

  /* ----- pumps and nozzles ----- */

  function updatePump(key: string, patch: Partial<PumpRow>) {
    touched();
    setPumps((rows) => rows.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  }

  function addPump() {
    touched();
    setPumps((rows) => {
      const number = nextNumber(rows);
      const fuel = fuels[0]?.code ?? "";
      return [
        ...rows,
        {
          key: newKey(),
          number,
          name: `Pump ${number}`,
          nozzles: [
            { key: newKey(), number: 1, name: "", fuelCode: fuel, tankNumber: onlyTankFor(fuel, tanks) },
          ],
        },
      ];
    });
  }

  function updateNozzle(pumpKey: string, nozzleKey: string, patch: Partial<NozzleRow>) {
    touched();
    setPumps((rows) =>
      rows.map((p) =>
        p.key !== pumpKey
          ? p
          : {
              ...p,
              nozzles: p.nozzles.map((n) => {
                if (n.key !== nozzleKey) return n;

                const next = { ...n, ...patch };

                // Changing the fuel: keep the tank only if it still holds that fuel
                if (patch.fuelCode !== undefined) {
                  const tank = tanks.find((t) => String(t.number) === n.tankNumber);
                  if (!tank || tank.fuelCode !== patch.fuelCode) {
                    next.tankNumber = onlyTankFor(patch.fuelCode, tanks);
                  }
                }

                return next;
              }),
            }
      )
    );
  }

  function addNozzle(pumpKey: string) {
    touched();
    const fuel = fuels[0]?.code ?? "";
    setPumps((rows) =>
      rows.map((p) =>
        p.key !== pumpKey
          ? p
          : {
              ...p,
              nozzles: [
                ...p.nozzles,
                {
                  key: newKey(),
                  number: nextNumber(p.nozzles),
                  name: "",
                  fuelCode: fuel,
                  tankNumber: onlyTankFor(fuel, tanks),
                },
              ],
            }
      )
    );
  }

  function removeNozzle(pumpKey: string, nozzleKey: string) {
    touched();
    setPumps((rows) =>
      rows.map((p) =>
        p.key !== pumpKey ? p : { ...p, nozzles: p.nozzles.filter((n) => n.key !== nozzleKey) }
      )
    );
  }

  /* ----- save ----- */

  async function handleSave() {
    setLocalError("");
    setSavedAt(null);

    if (!station.name.trim()) {
      setLocalError("Enter the station name.");
      return;
    }

    for (const f of fuels) {
      if (!(Number(f.price) > 0)) {
        setLocalError(`Enter the price per litre for ${f.name || "each fuel"}.`);
        return;
      }
    }

    for (const t of tanks) {
      if (!(Number(t.capacity) > 0)) {
        setLocalError(`Enter the capacity of ${t.name || `tank ${t.number}`} in litres.`);
        return;
      }
    }

    for (const p of pumps) {
      for (const n of p.nozzles) {
        if (!n.tankNumber) {
          setLocalError(
            `Choose which tank feeds ${n.name.trim() || defaultNozzleName(p, n, fuels)}.`
          );
          return;
        }
      }
    }

    const payload: StationConfigPayload = {
      station: {
        name: station.name.trim(),
        brandName: station.brandName.trim(),
        location: station.location.trim(),
        phone: station.phone.trim(),
        currency: station.currency.trim().toUpperCase(),
      },
      fuelTypes: fuels.map((f) => ({
        code: f.code.trim().toUpperCase(),
        name: f.name.trim(),
        price: Number(f.price),
      })),
      tanks: tanks.map((t) => ({
        number: t.number,
        name: t.name.trim(),
        fuelCode: t.fuelCode,
        capacityLitres: Number(t.capacity),
        lowLevelPct: Number(t.low),
        warningLevelPct: Number(t.warn),
      })),
      pumps: pumps.map((p) => ({
        number: p.number,
        name: p.name.trim(),
        nozzles: p.nozzles.map((n) => ({
          number: n.number,
          name: n.name.trim() || defaultNozzleName(p, n, fuels),
          fuelCode: n.fuelCode,
          tankNumber: Number(n.tankNumber),
        })),
      })),
    };

    if (await saveConfig(payload)) {
      setSavedAt(new Date());
      // Saved fuels are now identified by their code, so lock it
      setFuels((rows) => rows.map((f) => ({ ...f, saved: true })));
    }
  }

  return (
    <div className="space-y-6">

      <Section
        step={1}
        title="Station"
        hint="How this station appears across the app and on reports."
      >
        <div className="grid gap-4 md:grid-cols-2">
          <label>
            <Label>Station name</Label>
            <input
              className={input}
              value={station.name}
              onChange={(e) => { touched(); setStation({ ...station, name: e.target.value }); }}
              placeholder="e.g. Airport Road"
              disabled={disabled}
            />
          </label>
          <label>
            <Label>Brand (optional)</Label>
            <input
              className={input}
              value={station.brandName}
              onChange={(e) => { touched(); setStation({ ...station, brandName: e.target.value }); }}
              placeholder="e.g. Star Oil"
              disabled={disabled}
            />
          </label>
          <label>
            <Label>Location (optional)</Label>
            <input
              className={input}
              value={station.location}
              onChange={(e) => { touched(); setStation({ ...station, location: e.target.value }); }}
              disabled={disabled}
            />
          </label>
          <div className="grid grid-cols-2 gap-4">
            <label>
              <Label>Phone (optional)</Label>
              <input
                className={input}
                value={station.phone}
                onChange={(e) => { touched(); setStation({ ...station, phone: e.target.value }); }}
                disabled={disabled}
              />
            </label>
            <label>
              <Label>Currency</Label>
              <select
                className={input}
                value={station.currency}
                onChange={(e) => { touched(); setStation({ ...station, currency: e.target.value }); }}
                disabled={disabled}
              >
                {[...new Set([station.currency, ...CURRENCY_CODES])].map((c) => (
                  <option key={c} value={c}>
                    {c} ({symbolFor(c)})
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </Section>

      <Section
        step={2}
        title="Fuels and prices"
        hint="Every fuel this station sells, with today's pump price per litre."
      >
        <div className="space-y-3">
          {fuels.map((f) => (
            <div key={f.key} className="grid grid-cols-2 items-end gap-3 border-b border-border pb-3 last:border-b-0 sm:grid-cols-[110px_1fr_160px_40px] sm:border-b-0 sm:pb-0">
              <label>
                <Label>Code</Label>
                <input
                  className={input}
                  value={f.code}
                  onChange={(e) => updateFuel(f.key, { code: e.target.value.toUpperCase() })}
                  disabled={disabled || f.saved}
                  title={f.saved ? "A saved fuel keeps its code" : undefined}
                  maxLength={20}
                />
              </label>
              <label>
                <Label>Name</Label>
                <input
                  className={input}
                  value={f.name}
                  onChange={(e) => updateFuel(f.key, { name: e.target.value })}
                  placeholder="e.g. Super"
                  disabled={disabled}
                />
              </label>
              <label>
                <Label>Price ({symbol} / litre)</Label>
                <input
                  className={input}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={f.price}
                  onChange={(e) => updateFuel(f.key, { price: e.target.value })}
                  placeholder="0.00"
                  disabled={disabled}
                />
              </label>
              <button
                type="button"
                className={iconButton}
                onClick={() => removeFuel(f.key)}
                disabled={disabled || fuels.length === 1}
                aria-label={`Remove ${f.name || "fuel"}`}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}

          <button
            type="button"
            className={addButton}
            onClick={() => {
              touched();
              setFuels((rows) => [...rows, { key: newKey(), code: "", name: "", price: "", saved: false }]);
            }}
            disabled={disabled}
          >
            <Plus size={16} /> Add fuel
          </button>
        </div>
      </Section>

      <Section
        step={3}
        title="Tanks"
        hint="Alerts show on the dashboard when a tank falls to its warning and low percentages."
      >
        <div className="space-y-3">
          {tanks.map((t) => (
            <div
              key={t.key}
              className="grid grid-cols-2 items-end gap-3 border-b border-border pb-3 last:border-b-0 lg:grid-cols-[70px_1fr_150px_140px_90px_90px_40px] lg:border-b-0 lg:pb-0"
            >
              <div className="col-span-2 text-sm font-semibold text-text-secondary lg:col-span-1 lg:pb-2.5">Tank {t.number}</div>
              <label>
                <Label>Name</Label>
                <input
                  className={input}
                  value={t.name}
                  onChange={(e) => updateTank(t.key, { name: e.target.value })}
                  disabled={disabled}
                />
              </label>
              <label>
                <Label>Holds</Label>
                <select
                  className={input}
                  value={t.fuelCode}
                  onChange={(e) => updateTank(t.key, { fuelCode: e.target.value })}
                  disabled={disabled}
                >
                  <option value="">Choose fuel</option>
                  {fuels.filter((f) => f.code).map((f) => (
                    <option key={f.key} value={f.code}>{f.name || f.code}</option>
                  ))}
                </select>
              </label>
              <label>
                <Label>Capacity (L)</Label>
                <input
                  className={input}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={t.capacity}
                  onChange={(e) => updateTank(t.key, { capacity: e.target.value })}
                  placeholder="e.g. 45000"
                  disabled={disabled}
                />
              </label>
              <label>
                <Label>Low %</Label>
                <input
                  className={input}
                  type="number"
                  inputMode="decimal"
                  min="1"
                  max="99"
                  value={t.low}
                  onChange={(e) => updateTank(t.key, { low: e.target.value })}
                  disabled={disabled}
                />
              </label>
              <label>
                <Label>Warn %</Label>
                <input
                  className={input}
                  type="number"
                  inputMode="decimal"
                  min="2"
                  max="100"
                  value={t.warn}
                  onChange={(e) => updateTank(t.key, { warn: e.target.value })}
                  disabled={disabled}
                />
              </label>
              <button
                type="button"
                className={iconButton}
                onClick={() => removeTank(t.key)}
                disabled={disabled || tanks.length === 1}
                aria-label={`Remove ${t.name || `tank ${t.number}`}`}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}

          <button type="button" className={addButton} onClick={addTank} disabled={disabled}>
            <Plus size={16} /> Add tank
          </button>
        </div>
      </Section>

      <Section
        step={4}
        title="Pumps and nozzles"
        hint="For each nozzle, choose the fuel it dispenses and the tank it draws from. Leave a name blank to use the suggested one."
      >
        <div className="space-y-4">
          {pumps.map((p) => (
            <div key={p.key} className="space-y-3 rounded-xl border border-border bg-bg/40 p-3 sm:p-4">
              <div className="grid grid-cols-[70px_1fr_40px] items-end gap-3">
                <div className="pb-2.5 text-sm font-semibold text-primary">Pump {p.number}</div>
                <label>
                  <Label>Pump name</Label>
                  <input
                    className={input}
                    value={p.name}
                    onChange={(e) => updatePump(p.key, { name: e.target.value })}
                    disabled={disabled}
                  />
                </label>
                <button
                  type="button"
                  className={iconButton}
                  onClick={() => { touched(); setPumps((rows) => rows.filter((x) => x.key !== p.key)); }}
                  disabled={disabled || pumps.length === 1}
                  aria-label={`Remove ${p.name || `pump ${p.number}`}`}
                >
                  <Trash2 size={16} />
                </button>
              </div>

              {p.nozzles.map((n) => (
                <div
                  key={n.key}
                  className="grid grid-cols-2 items-end gap-3 border-t border-border pt-3 md:grid-cols-[70px_150px_170px_1fr_40px] md:border-t-0 md:pl-4 md:pt-0"
                >
                  <div className="col-span-2 text-xs font-medium text-text-secondary md:col-span-1 md:pb-2.5">Nozzle {n.number}</div>
                  <label>
                    <Label>Fuel</Label>
                    <select
                      className={input}
                      value={n.fuelCode}
                      onChange={(e) => updateNozzle(p.key, n.key, { fuelCode: e.target.value })}
                      disabled={disabled}
                    >
                      <option value="">Choose fuel</option>
                      {fuels.filter((f) => f.code).map((f) => (
                        <option key={f.key} value={f.code}>{f.name || f.code}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <Label>Draws from</Label>
                    <select
                      className={input}
                      value={n.tankNumber}
                      onChange={(e) => updateNozzle(p.key, n.key, { tankNumber: e.target.value })}
                      disabled={disabled}
                    >
                      <option value="">Choose tank</option>
                      {tanks
                        .filter((t) => t.fuelCode === n.fuelCode)
                        .map((t) => (
                          <option key={t.key} value={String(t.number)}>
                            {t.name || `Tank ${t.number}`}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label>
                    <Label>Nozzle name</Label>
                    <input
                      className={input}
                      value={n.name}
                      onChange={(e) => updateNozzle(p.key, n.key, { name: e.target.value })}
                      placeholder={defaultNozzleName(p, n, fuels)}
                      disabled={disabled}
                    />
                  </label>
                  <button
                    type="button"
                    className={iconButton}
                    onClick={() => removeNozzle(p.key, n.key)}
                    disabled={disabled || p.nozzles.length === 1}
                    aria-label={`Remove nozzle ${n.number}`}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}

              <button
                type="button"
                className={`${addButton} ml-4`}
                onClick={() => addNozzle(p.key)}
                disabled={disabled}
              >
                <Plus size={16} /> Add nozzle
              </button>
            </div>
          ))}

          <button type="button" className={addButton} onClick={addPump} disabled={disabled}>
            <Plus size={16} /> Add pump
          </button>
        </div>
      </Section>

      {!readOnly && (
        <div className="sticky bottom-0 flex items-center justify-end gap-4 border-t border-border bg-bg/95 py-4 backdrop-blur">
          {error && (
            <p role="alert" className="mr-auto text-sm text-red-300">
              {error}
            </p>
          )}

          {savedAt && !error && (
            <p role="status" className="mr-auto text-sm text-primary">
              Saved at {savedAt.toLocaleTimeString()}.
              {mode === "settings" && " Removed items are switched off, and their history is kept."}
            </p>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="rounded-xl bg-primary px-8 py-3 font-semibold text-ink transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving
              ? "Saving..."
              : mode === "first-run"
                ? "Finish setup"
                : "Save changes"}
          </button>
        </div>
      )}
    </div>
  );
}
