import type ExcelJSType from "exceljs";
import type { Report, ReportColumnType, ReportSection } from "../api";

type ExcelModule = typeof ExcelJSType;
type Workbook = ExcelJSType.Workbook;
type Worksheet = ExcelJSType.Worksheet;
type Cell = ExcelJSType.Cell;
type Value = string | number | null | undefined;

export interface ExportMeta {
  station: string;
  currency: string;
  generatedBy: string;
  generatedAt?: Date;
}

/* ---------- look ---------- */

const FONT = "Calibri";
const BRAND = "FF14532D"; // dark green title band
const HEAD_FILL = "FFE8F5EA";
const ZEBRA_FILL = "FFF7F9F8";
const TOTAL_FILL = "FFEEF2F0";
const LINE = "FFD0D7D3";
const MUTED = "FF5F6B66";

const thin = { style: "thin" as const, color: { argb: LINE } };

/** Number formats; negatives show red with a minus sign. */
const FORMATS: Partial<Record<ReportColumnType, string>> = {
  money: "#,##0.00;[Red]-#,##0.00",
  litres: "#,##0.00;[Red]-#,##0.00",
  number: "#,##0;[Red]-#,##0",
  percent: '0.00"%";[Red]-0.00"%"',
};
const DATE_FMT = "dd mmm yyyy";
const DATETIME_FMT = "dd mmm yyyy hh:mm";

const isNumeric = (t: ReportColumnType) => t in FORMATS;

/* ---------- values ---------- */

/** "2026-11-20" or "2026-11-20 09:00" from the server become real Excel dates. */
function toCellValue(value: Value, type: ReportColumnType): { value: string | number | Date; fmt?: string } {
  if (value === null || value === undefined) return { value: "" };

  if (type === "date" && typeof value === "string") {
    const m = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/);
    if (m) {
      const [, y, mo, d, h, mi] = m;
      const date = new Date(Date.UTC(+y, +mo - 1, +d, h ? +h : 0, mi ? +mi : 0));
      return { value: date, fmt: h ? DATETIME_FMT : DATE_FMT };
    }
  }

  if (typeof value === "number") return { value, fmt: FORMATS[type] };
  return { value };
}

/** Roughly how wide a value looks once Excel formats it. */
function displayLength(value: Value, type: ReportColumnType): number {
  if (value === null || value === undefined || value === "") return 0;
  if (type === "date" && typeof value === "string") return value.length > 10 ? 17 : 11;
  if (typeof value === "number") {
    const digits = Math.abs(Math.trunc(value)).toString().length;
    const commas = Math.floor((digits - 1) / 3);
    const decimals = type === "number" ? 0 : 3;
    return digits + commas + decimals + (value < 0 ? 1 : 0) + (type === "percent" ? 1 : 0);
  }
  return String(value).length;
}

function headerLabel(label: string, type: ReportColumnType, currency: string) {
  if (type === "money") return currency ? `${label} (${currency})` : label;
  if (type === "litres") return `${label} (L)`;
  return label;
}

const longestWord = (s: string) => Math.max(...s.split(/\s+/).map((w) => w.length));

/** Excel sheet names: up to 31 characters, none of []:*?/\ and unique in the file. */
function sheetName(title: string, used: Set<string>): string {
  const base = title.replace(/[[\]:*?/\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || "Sheet";
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 26)} ${i}`;
  used.add(name.toLowerCase());
  return name;
}

/** Ampersands are codes in Excel page headers and footers. */
const footerText = (s: string) => s.replace(/&/g, "&&");

/* ---------- cell styling helpers ---------- */

function style(cell: Cell, opts: { bold?: boolean; size?: number; color?: string; italic?: boolean; fill?: string }) {
  cell.font = {
    name: FONT,
    size: opts.size ?? 11,
    bold: opts.bold,
    italic: opts.italic,
    color: opts.color ? { argb: opts.color } : undefined,
  };
  if (opts.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: opts.fill } };
}

function setupPage(sheet: Worksheet, footer: string) {
  sheet.pageSetup = {
    paperSize: 9, // A4
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    horizontalCentered: true,
    margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
  };
  sheet.headerFooter = { oddFooter: `&L&8${footerText(footer)}&R&8Page &P of &N` };
}

/** One banner row spanning `width` columns. */
function banner(sheet: Worksheet, text: string, width: number, opts: Parameters<typeof style>[1], height?: number) {
  const row = sheet.addRow([text]);
  if (width > 1) sheet.mergeCells(row.number, 1, row.number, width);
  style(row.getCell(1), opts);
  row.getCell(1).alignment = { vertical: "middle", horizontal: "left", indent: opts.fill ? 1 : 0 };
  if (height) row.height = height;
  return row;
}

/** Writes a table (header, rows, totals) starting at the next row. */
function writeTable(sheet: Worksheet, section: Extract<ReportSection, { kind: "table" }>, currency: string) {
  const afterNumber = (i: number) => i > 0 && !isNumeric(section.columns[i].type) && isNumeric(section.columns[i - 1].type);
  const header = sheet.addRow(section.columns.map((c) => headerLabel(c.label, c.type, currency)));
  const headerLines = Math.max(
    1,
    ...section.columns.map((c, i) => {
      const width = (sheet.getColumn(i + 1).width ?? 12) - 0.5;
      return Math.ceil(headerLabel(c.label, c.type, currency).length / Math.max(width, 1));
    })
  );
  header.height = headerLines > 1 ? 15 * Math.min(headerLines, 3) + 4 : 20;
  section.columns.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    style(cell, { bold: true, fill: HEAD_FILL });
    cell.alignment = {
      vertical: "middle",
      horizontal: isNumeric(c.type) ? "right" : "left",
      wrapText: true,
      indent: afterNumber(i) ? 1 : 0,
    };
    cell.border = { top: thin, bottom: { style: "medium", color: { argb: BRAND } } };
  });

  const putRow = (values: Record<string, Value>, kind: "row" | "total", zebra: boolean) => {
    const row = sheet.addRow([]);
    section.columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      const { value, fmt } = toCellValue(values[c.key], c.type);
      cell.value = value;
      if (fmt) cell.numFmt = fmt;
      style(cell, {
        bold: kind === "total",
        fill: kind === "total" ? TOTAL_FILL : zebra ? ZEBRA_FILL : undefined,
      });
      cell.alignment = {
        vertical: "top",
        horizontal: isNumeric(c.type) ? "right" : "left",
        wrapText: !isNumeric(c.type),
        indent: afterNumber(i) ? 1 : 0,
      };
      cell.border =
        kind === "total" ? { top: { style: "thin", color: { argb: BRAND } }, bottom: { style: "double", color: { argb: BRAND } } } : { bottom: thin };
    });
    return row;
  };

  section.rows.forEach((r, i) => putRow(r, "row", i % 2 === 1));
  if (section.totals) putRow(section.totals, "total", false);
  return header.number;
}

/* ---------- workbook ---------- */

/**
 * Builds the workbook. Sheet 1 ("Report") is the whole report laid out like
 * the screen, ready to print on A4. Each table then gets its own sheet with a
 * filter and a frozen header for sorting and working with the numbers.
 * Numbers stay numbers and dates stay dates, so Excel can add and sort them.
 */
export function buildReportWorkbook(ExcelJS: ExcelModule, report: Report, meta: ExportMeta): Workbook {
  const book = new ExcelJS.Workbook();
  const generatedAt = meta.generatedAt ?? new Date();
  book.creator = meta.generatedBy || "Fuel Station Manager";
  book.created = generatedAt;
  book.title = `${report.title} - ${report.subtitle}`;

  const stamp = generatedAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  const metaLine = [
    meta.currency ? `Amounts in ${meta.currency}, litres in L` : "Litres in L",
    `Generated ${stamp}${meta.generatedBy ? ` by ${meta.generatedBy}` : ""}`,
  ].join(" · ");
  const heading = meta.station ? `${meta.station} — ${report.title}` : report.title;
  const footer = `${heading} · ${report.subtitle}`;

  const tables = report.sections.filter((s): s is Extract<ReportSection, { kind: "table" }> => s.kind === "table");
  const pairs = report.sections.filter((s): s is Extract<ReportSection, { kind: "pairs" }> => s.kind === "pairs");

  /* ----- sheet 1: the full report ----- */

  const sheet = book.addWorksheet("Report", { views: [{ showGridLines: false }] });
  setupPage(sheet, footer);

  // Column widths are shared by every section on this sheet, so size each
  // column for the widest thing any section puts in it.
  const span = Math.max(2, ...tables.map((t) => t.columns.length));
  const widths = Array.from({ length: span }, () => 8);
  const fit = (i: number, len: number, cap: number) => (widths[i] = Math.max(widths[i], Math.min(len, cap) + 2));
  for (const t of tables) {
    t.columns.forEach((c, i) => {
      // Headers wrap onto two lines, so they only need about half their length.
      fit(i, Math.ceil(headerLabel(c.label, c.type, meta.currency).length / (c.label.includes(" ") ? 2 : 1)), 16);
      fit(i, longestWord(headerLabel(c.label, c.type, meta.currency)) + 1, 20);
      for (const r of [...t.rows, ...(t.totals ? [t.totals] : [])]) fit(i, displayLength(r[c.key], c.type), isNumeric(c.type) ? 18 : 34);
    });
  }
  for (const p of pairs) {
    for (const item of p.items) {
      fit(0, item.label.length, 34);
      fit(1, displayLength(item.value, item.type), 34);
    }
  }
  widths.forEach((w, i) => (sheet.getColumn(i + 1).width = w));

  banner(sheet, heading, span, { bold: true, size: 16, color: "FFFFFFFF", fill: BRAND }, 30);
  banner(sheet, report.subtitle, span, { size: 12, bold: true }, 20);
  banner(sheet, metaLine, span, { italic: true, color: MUTED, size: 9 });

  for (const section of report.sections) {
    sheet.addRow([]);
    const own = section.kind === "table" && section.rows.length > 0 ? Math.max(section.columns.length, 2) : span;
    const title = banner(sheet, section.title, own, { bold: true, size: 13, color: BRAND }, 22);
    for (let c = 1; c <= own; c++) title.getCell(c).border = { bottom: { style: "thin", color: { argb: BRAND } } };

    if (section.kind === "pairs") {
      section.items.forEach((item, i) => {
        const row = sheet.addRow([]);
        const label = row.getCell(1);
        label.value = item.label;
        style(label, { color: MUTED, fill: i % 2 ? ZEBRA_FILL : undefined });
        label.border = { bottom: thin };

        const cell = row.getCell(2);
        const { value, fmt } = toCellValue(item.value, item.type);
        cell.value = value === "" ? "—" : value;
        if (fmt) cell.numFmt = fmt;
        style(cell, { bold: true, fill: i % 2 ? ZEBRA_FILL : undefined });
        cell.alignment = { horizontal: isNumeric(item.type) ? "right" : "left", wrapText: !isNumeric(item.type) };
        cell.border = { bottom: thin };
      });
      continue;
    }

    if (section.note) banner(sheet, section.note, span, { italic: true, color: MUTED, size: 10 });

    if (section.rows.length === 0) {
      banner(sheet, "Nothing recorded in this period.", span, { italic: true, color: MUTED });
      continue;
    }
    writeTable(sheet, section, meta.currency);
  }

  /* ----- one working sheet per table ----- */

  const used = new Set(["report"]);
  for (const section of tables) {
    if (section.rows.length === 0) continue;

    const data = book.addWorksheet(sheetName(section.title, used));
    setupPage(data, `${heading} · ${section.title} · ${report.subtitle}`);

    section.columns.forEach((c, i) => {
      const longest = Math.max(
        Math.ceil(headerLabel(c.label, c.type, meta.currency).length / (c.label.includes(" ") ? 2 : 1)),
        longestWord(headerLabel(c.label, c.type, meta.currency)) + 1,
        ...section.rows.map((r) => displayLength(r[c.key], c.type)),
        section.totals ? displayLength(section.totals[c.key], c.type) : 0
      );
      data.getColumn(i + 1).width = Math.min(Math.max(longest + 3, 10), isNumeric(c.type) ? 20 : 40);
    });

    const width = section.columns.length;
    banner(data, `${section.title} — ${report.subtitle}`, width, { bold: true, size: 13, color: BRAND }, 22);
    banner(data, `${heading} · ${metaLine}`, width, { italic: true, color: MUTED, size: 9 });

    const headerRow = writeTable(data, section, meta.currency);
    const lastDataRow = headerRow + section.rows.length;

    data.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: lastDataRow, column: width } };
    data.views = [{ state: "frozen", ySplit: headerRow, xSplit: 0, showGridLines: true }];
    data.pageSetup.printTitlesRow = `${headerRow}:${headerRow}`;
  }

  return book;
}

/** Builds the .xlsx and downloads it. The Excel library loads only when someone exports. */
export async function downloadReportExcel(report: Report, meta: ExportMeta, fileName: string) {
  const { default: ExcelJS } = await import("exceljs");
  const book = buildReportWorkbook(ExcelJS, report, meta);

  const buffer = await book.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  );

  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
