import { readFileSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { parse as parseCsv } from "csv-parse/sync";

export type Cell = string | number | boolean | Date | null;
export type Row = [number, Cell[]];

/** Uniform view of an .xlsx sheet or a .csv: rows are [row_number, cells[]]; hyperlinks keyed "row,col". */
export class Sheet {
  rows: Row[] = [];
  hyperlinks = new Map<string, string>();
  title: string | null = null;

  static async open(file: string, sheetName?: string | null, needHyperlinks = false): Promise<Sheet> {
    const s = new Sheet();
    if (path.extname(file).toLowerCase() === ".csv") {
      let text = readFileSync(file, "utf8");
      if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
      const recs: string[][] = parseCsv(text, { relax_column_count: true, skip_empty_lines: false, relax_quotes: true });
      recs.forEach((r, i) => s.rows.push([i + 1, r]));
      return s;
    }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file);
    const ws = findSheet(wb, sheetName ?? "");
    s.title = ws.name;
    const maxC = ws.columnCount;
    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const cells: Cell[] = [];
      for (let c = 1; c <= maxC; c++) {
        const cell = row.getCell(c);
        cells.push(cellValue(cell));
        if (needHyperlinks && cell.hyperlink && cell.type !== ExcelJS.ValueType.Null) s.hyperlinks.set(`${r},${c}`, String(cell.hyperlink));
      }
      s.rows.push([r, cells]);
    }
    return s;
  }
}

function findSheet(wb: ExcelJS.Workbook, name: string): ExcelJS.Worksheet {
  const exact = wb.getWorksheet(name);
  if (exact) return exact;
  const want = String(name).trim().toLowerCase();
  const hit = wb.worksheets.find((w) => w.name.trim().toLowerCase() === want);
  if (hit) return hit;
  throw new Error(`sheet '${name}' not found in [${wb.worksheets.map((w) => w.name).join(", ")}]`);
}

/** Value of a cell like openpyxl(data_only=True): formula results, plain text for rich text/hyperlinks, null for merged-over cells. */
function cellValue(cell: ExcelJS.Cell): Cell {
  if (cell.isMerged && cell.master !== cell) return null;
  let v: unknown = cell.value;
  if (v === null || v === undefined) return null;
  if (typeof v === "object" && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    if ("result" in o) v = o.result ?? null;
    else if ("richText" in o) v = (o.richText as { text: string }[]).map((t) => t.text).join("");
    else if ("text" in o) v = o.text;
    else if ("error" in o) v = o.error;
    if (v !== null && typeof v === "object" && !(v instanceof Date)) {
      const o2 = v as Record<string, unknown>;
      if ("error" in o2) v = o2.error;
      else if ("richText" in o2) v = (o2.richText as { text: string }[]).map((t) => t.text).join("");
      else if ("text" in o2) v = o2.text;
    }
  }
  return (v ?? null) as Cell;
}
