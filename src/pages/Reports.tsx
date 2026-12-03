import { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Printer } from "lucide-react";

import { getRangeReport, getShiftReport, type Report, type ReportColumnType, type ReportSection } from "../api";
import { currentStationId, useConfigStore } from "../store/configStore";
import { useAuthStore } from "../store/authStore";
import { currencySymbol, formatNumber } from "../utils/stationConfig";
import { localDateString } from "../utils/dates";
import { downloadReportExcel } from "../utils/exportExcel";
import ShiftPicker, { NoShifts, useShiftSelection } from "../components/shift/ShiftPicker";

const REPORTS = [
  { id: "shift", name: "Shift report", about: "Everything about one shift: readings, money, tanks, deliveries." },
  { id: "sales", name: "Sales", about: "Litres and money by day, fuel, price and nozzle, and how it was paid." },
  { id: "attendants", name: "Attendants", about: "Who was short or over, and how often." },
  { id: "stock", name: "Stock and losses", about: "Each tank's dips against the books: gains and losses." },
  { id: "deliveries", name: "Deliveries", about: "Waybills against litres received, by supplier." },
  { id: "banking", name: "Banking", about: "Cash counted at closing against what was banked." },
  { id: "credit", name: "Credit customers", about: "What each customer owed, bought and paid." },
  { id: "expenses", name: "Expenses", about: "Cash paid out, by category." },
  { id: "prices", name: "Price history", about: "Every price in force during the period." },
];

const REPORT_ROLES = ["ADMIN", "MANAGER", "ACCOUNTANT"];

/* ----- date helpers for the quick ranges ----- */

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

function quickRanges() {
  const today = new Date();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const lastMonthEnd = addDays(monthStart, -1);
  const lastMonthStart = new Date(lastMonthEnd.getFullYear(), lastMonthEnd.getMonth(), 1);

  return [
    { label: "Today", from: today, to: today },
    { label: "Yesterday", from: addDays(today, -1), to: addDays(today, -1) },
    { label: "Last 7 days", from: addDays(today, -6), to: today },
    { label: "This month", from: monthStart, to: today },
    { label: "Last month", from: lastMonthStart, to: lastMonthEnd },
  ].map((r) => ({ label: r.label, from: localDateString(r.from), to: localDateString(r.to) }));
}

/* ----- cells ----- */

function formatCell(value: string | number | null | undefined, type: ReportColumnType): string {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "string") return value;

  switch (type) {
    case "money":
    case "litres":
      return formatNumber(value);
    case "percent":
      return `${value.toFixed(2)}%`;
    case "number":
      return value.toLocaleString();
    default:
      return String(value);
  }
}

const isNumeric = (t: ReportColumnType) => t === "money" || t === "litres" || t === "number" || t === "percent";

const heading = (label: string, type: ReportColumnType) =>
  type === "money" ? `${label} (${currencySymbol()})` : type === "litres" ? `${label} (L)` : label;

function SectionView({ section }: { section: ReportSection }) {
  const box = "rounded-2xl bg-surface p-6";

  if (section.kind === "pairs") {
    return (
      <section className={box}>
        <h2 className="mb-4 text-xl font-bold text-white">{section.title}</h2>
        <dl className="grid gap-x-10 gap-y-2 md:grid-cols-2">
          {section.items.map((item) => (
            <div key={item.label} className="flex justify-between gap-4 border-b border-gray-800 py-1.5">
              <dt className="text-gray-400">{item.label}</dt>
              <dd
                className={`text-right font-semibold ${
                  typeof item.value === "number" && item.value < 0 ? "text-red-400" : "text-white"
                }`}
              >
                {item.type === "money" && item.value !== null && item.value !== "" ? `${currencySymbol()}\u00a0` : ""}
                {formatCell(item.value, item.type) || "—"}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    );
  }

  return (
    <section className={box}>
      <h2 className="text-xl font-bold text-white">{section.title}</h2>
      {section.note && <p className="mt-1 text-sm text-gray-400">{section.note}</p>}

      {section.rows.length === 0 ? (
        <p className="mt-4 text-gray-400">Nothing recorded in this period.</p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-700 text-gray-400">
                {section.columns.map((c) => (
                  <th key={c.key} className={`whitespace-nowrap py-2 pr-4 font-medium ${isNumeric(c.type) ? "text-right" : "text-left"}`}>
                    {heading(c.label, c.type)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {section.rows.map((row, i) => (
                <tr key={i} className="border-b border-gray-800 text-gray-200">
                  {section.columns.map((c) => {
                    const v = row[c.key];
                    return (
                      <td
                        key={c.key}
                        className={`py-2 pr-4 ${isNumeric(c.type) ? "whitespace-nowrap text-right tabular-nums" : ""} ${
                          typeof v === "number" && v < 0 ? "text-red-400" : ""
                        }`}
                      >
                        {formatCell(v, c.type)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            {section.totals && (
              <tfoot>
                <tr className="font-bold text-white">
                  {section.columns.map((c) => {
                    const v = section.totals![c.key];
                    return (
                      <td
                        key={c.key}
                        className={`py-2 pr-4 ${isNumeric(c.type) ? "whitespace-nowrap text-right tabular-nums" : ""} ${
                          typeof v === "number" && v < 0 ? "text-red-400" : ""
                        }`}
                      >
                        {formatCell(v, c.type)}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </section>
  );
}

/* =========================
   PAGE
========================= */

export default function Reports() {
  const user = useAuthStore((s) => s.user);
  const station = useConfigStore((s) => s.config?.station);
  const allowed = REPORT_ROLES.includes(user?.role ?? "");

  const [type, setType] = useState("sales");
  const ranges = useMemo(quickRanges, []);
  const [from, setFrom] = useState(ranges[2].from);
  const [to, setTo] = useState(ranges[2].to);

  const { shifts, selectedId, select, error: shiftsError } = useShiftSelection();

  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [generatedAt, setGeneratedAt] = useState<Date | null>(null);

  useEffect(() => {
    if (!allowed) return;
    if (type === "shift" && selectedId === null) return;
    if (type !== "shift" && (!from || !to)) return;

    let cancelled = false;
    setLoading(true);
    setError("");

    const work =
      type === "shift" ? getShiftReport(selectedId!) : getRangeReport(type, currentStationId(), from, to);

    work
      .then((r) => {
        if (cancelled) return;
        setReport(r);
        setGeneratedAt(new Date());
      })
      .catch((err) => {
        if (cancelled) return;
        setReport(null);
        setError(err instanceof Error ? err.message : "Could not build the report");
      })
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [allowed, type, from, to, selectedId]);

  if (!allowed) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold sm:text-3xl text-white">Reports</h1>
        <p className="rounded-xl border border-gray-700 bg-surface p-4 text-gray-300">
          Reports are available to administrators, managers and the accountant.
        </p>
      </div>
    );
  }

  const stationName = [station?.brandName, station?.name].filter(Boolean).join(" · ");

  async function exportExcel() {
    if (!report) return;
    setExporting(true);
    try {
      const period = type === "shift" ? report.subtitle.split(" · ").slice(1).join(" ") : `${from}_to_${to}`;
      await downloadReportExcel(
        report,
        {
          station: stationName,
          currency: currencySymbol(),
          generatedBy: user?.fullName ?? "",
          generatedAt: generatedAt ?? undefined,
        },
        `${report.title} ${period}.xlsx`.replace(/[\\/:*?"<>|]/g, "-")
      );
    } catch (err) {
      setError(err instanceof Error ? `Could not create the Excel file: ${err.message}` : "Could not create the Excel file");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">

      <div className="no-print space-y-6">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl text-white">Reports</h1>
          <p className="text-gray-400">Choose a report and a period. Download it for Excel, or print it or save it as a PDF.</p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {REPORTS.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={type === r.id}
              onClick={() => setType(r.id)}
              className={`rounded-xl border p-4 text-left transition-colors ${
                type === r.id
                  ? "border-green-500 bg-green-500/10"
                  : "border-gray-700 bg-surface hover:border-gray-500"
              }`}
            >
              <p className="font-semibold text-white">{r.name}</p>
              <p className="mt-1 text-xs text-gray-400">{r.about}</p>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-4 rounded-2xl bg-surface p-5">
          {type === "shift" ? (
            shiftsError ? (
              <p className="text-red-300">{shiftsError}</p>
            ) : shifts === null ? (
              <p className="text-gray-400">Loading shifts...</p>
            ) : shifts.length === 0 ? (
              <NoShifts title="" />
            ) : (
              <ShiftPicker shifts={shifts} selectedId={selectedId} onSelect={select} />
            )
          ) : (
            <>
              <label className="text-sm text-gray-400">
                <span className="mb-1 block">From</span>
                <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="rounded-xl bg-bg px-3 py-2 text-white" />
              </label>
              <label className="text-sm text-gray-400">
                <span className="mb-1 block">To</span>
                <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="rounded-xl bg-bg px-3 py-2 text-white" />
              </label>
              <div className="flex flex-wrap gap-2">
                {ranges.map((r) => (
                  <button
                    key={r.label}
                    type="button"
                    onClick={() => { setFrom(r.from); setTo(r.to); }}
                    className={`rounded-lg border px-3 py-2 text-sm ${
                      from === r.from && to === r.to
                        ? "border-green-500 text-green-400"
                        : "border-gray-700 text-gray-300 hover:border-gray-500"
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="ml-auto flex gap-3">
            <button
              type="button"
              onClick={exportExcel}
              disabled={!report || loading || exporting}
              className="flex items-center gap-2 rounded-xl bg-green-600 px-5 py-2.5 font-semibold text-on-accent hover:bg-green-500 disabled:opacity-50"
            >
              <FileSpreadsheet size={18} /> {exporting ? "Preparing..." : "Download Excel"}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!report || loading}
              className="flex items-center gap-2 rounded-xl border border-gray-600 px-5 py-2.5 font-semibold text-gray-200 hover:border-gray-400 disabled:opacity-50"
            >
              <Printer size={18} /> Print / Save as PDF
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">{error}</div>
      )}

      {loading && !report && <p className="py-12 text-center text-gray-400">Building the report...</p>}

      {report && (
        <div className={`print-area space-y-6 ${loading ? "opacity-50" : ""}`}>
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-green-400">{stationName}</p>
            <h2 className="text-2xl font-bold text-white">{report.title}</h2>
            <p className="text-gray-400">{report.subtitle}</p>
            <p className="print-only mt-1 text-xs">
              Amounts in {station?.currency}. Printed {generatedAt?.toLocaleString()} by {user?.fullName}.
            </p>
          </div>

          {report.sections.map((s) => (
            <SectionView key={s.title} section={s} />
          ))}
        </div>
      )}

    </div>
  );
}
