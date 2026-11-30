import type { Report, ReportColumnType } from "../api";

const FORMATS: Partial<Record<ReportColumnType, string>> = {
  money: "#,##0.00",
  litres: "#,##0.00",
  number: "#,##0",
  percent: '0.00"%"',
};

/** Excel sheet names: 31 characters, no []:*?/\ and unique within the file */
function sheetName(title: string, used: Set<string>): string {
  const base = title.replace(/[[\]:*?/\\]/g, " ").slice(0, 28).trim() || "Sheet";
  let name = base;
  for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base.slice(0, 26)} ${i}`;
  used.add(name.toLowerCase());
  return name;
}

/**
 * Builds a real .xlsx (one sheet per table) and downloads it. Numbers stay
 * numbers so they can be added up in Excel. The Excel library is only loaded
 * when someone actually exports.
 */
export async function downloadReportExcel(
  report: Report,
  meta: { station: string; currency: string; generatedBy: string },
  fileName: string
) {
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  book.creator = meta.generatedBy;
  book.created = new Date();

  const used = new Set<string>();

  for (const section of report.sections) {
    const sheet = book.addWorksheet(sheetName(section.title, used));

    sheet.addRow([`${meta.station} · ${report.title}`]).font = { bold: true, size: 14 };
    sheet.addRow([report.subtitle]);
    sheet.addRow([section.title]).font = { bold: true, size: 12 };
    sheet.addRow([`Amounts in ${meta.currency}. Generated ${new Date().toLocaleString()} by ${meta.generatedBy}.`]).font = {
      italic: true,
      color: { argb: "FF666666" },
    };
    if (section.kind === "table" && section.note) sheet.addRow([section.note]).font = { italic: true };
    sheet.addRow([]);

    if (section.kind === "pairs") {
      for (const item of section.items) {
        const row = sheet.addRow([item.label, item.value ?? ""]);
        const fmt = FORMATS[item.type];
        if (fmt && typeof item.value === "number") row.getCell(2).numFmt = fmt;
      }
      sheet.getColumn(1).width = 36;
      sheet.getColumn(2).width = 28;
      continue;
    }

    const header = sheet.addRow(section.columns.map((c) => c.label));
    header.font = { bold: true };
    header.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F5EA" } };
      cell.border = { bottom: { style: "thin" } };
    });

    const addRow = (values: Record<string, string | number | null>, bold = false) => {
      const row = sheet.addRow(section.columns.map((c) => values[c.key] ?? ""));
      section.columns.forEach((c, i) => {
        const fmt = FORMATS[c.type];
        if (fmt) row.getCell(i + 1).numFmt = fmt;
      });
      if (bold) {
        row.font = { bold: true };
        row.eachCell((cell) => (cell.border = { top: { style: "thin" } }));
      }
    };

    section.rows.forEach((r) => addRow(r));
    if (section.totals) addRow(section.totals, true);

    section.columns.forEach((c, i) => {
      const longest = Math.max(
        c.label.length,
        ...section.rows.map((r) => String(r[c.key] ?? "").length + (FORMATS[c.type] ? 3 : 0))
      );
      sheet.getColumn(i + 1).width = Math.min(Math.max(longest + 2, 10), 50);
    });
  }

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
