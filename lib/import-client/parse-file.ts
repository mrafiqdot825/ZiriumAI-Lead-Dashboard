import ExcelJS from "exceljs";

export type CellValue = string | number | boolean | Date | null;
export type SheetRow = [number, CellValue[]];

export interface ParsedSheet {
  name: string;
  rows: SheetRow[];
  hyperlinks: Record<string, string>; // key: `${row},${col}` (1-based)
}

export interface ParsedWorkbook {
  fileName: string;
  fileSha256: string;
  sheets: ParsedSheet[];
}

const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MB client-side guard

/**
 * Compute lowercase 64-char SHA-256 hex digest using Web Crypto.
 */
export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Pure RFC 4180 CSV parser supporting BOM, quoted commas/newlines, and variable column counts.
 */
export function parseCsvText(rawText: string): SheetRow[] {
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const rows: SheetRow[] = [];
  let row: CellValue[] = [];
  let field = "";
  let inQuotes = false;
  let rowNum = 1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field === "") {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.length > 0 ? field : null);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i += 1;
      }
      row.push(field.length > 0 ? field : null);
      rows.push([rowNum, row]);
      rowNum += 1;
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.length > 0 ? field : null);
    rows.push([rowNum, row]);
  }

  return rows;
}

function extractExcelCellValue(cell: ExcelJS.Cell): { value: CellValue; hyperlink: string | null } {
  if (cell.isMerged && cell.master !== cell) {
    return { value: null, hyperlink: null };
  }

  let hyperlink: string | null =
    cell.hyperlink && cell.type !== ExcelJS.ValueType.Null ? String(cell.hyperlink) : null;

  let v: unknown = cell.value;
  if (v === null || v === undefined) {
    return { value: null, hyperlink };
  }

  if (typeof v === "object" && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    if (typeof o.formula === "string") {
      const hlMatch = o.formula.match(/HYPERLINK\s*\(\s*"([^"]+)"/i);
      if (hlMatch && hlMatch[1] && !hyperlink) {
        hyperlink = hlMatch[1];
      }
    }
    if ("result" in o) {
      v = o.result ?? null;
    } else if ("richText" in o && Array.isArray(o.richText)) {
      v = (o.richText as Array<{ text?: string }>).map((t) => t.text ?? "").join("");
    } else if ("text" in o) {
      v = o.text;
    } else if ("error" in o) {
      v = o.error;
    }

    if (v !== null && typeof v === "object" && !(v instanceof Date)) {
      const o2 = v as Record<string, unknown>;
      if ("richText" in o2 && Array.isArray(o2.richText)) {
        v = (o2.richText as Array<{ text?: string }>).map((t) => t.text ?? "").join("");
      } else if ("text" in o2) {
        v = o2.text;
      } else if ("error" in o2) {
        v = o2.error;
      }
    }
  }

  return { value: (v ?? null) as CellValue, hyperlink };
}

export async function parseUploadedFile(file: File): Promise<ParsedWorkbook> {
  const lowerName = file.name.toLowerCase();
  const isCsv = lowerName.endsWith(".csv");
  const isXlsx = lowerName.endsWith(".xlsx");

  if (!isCsv && !isXlsx) {
    throw new Error("Only .xlsx and .csv files are supported.");
  }
  if (file.size === 0) {
    throw new Error("The selected file is empty.");
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error("File exceeds the 50 MB browser parsing limit.");
  }

  const buffer = await file.arrayBuffer();
  const fileSha256 = await sha256Hex(buffer);

  if (isCsv) {
    const text = new TextDecoder("utf-8").decode(buffer);
    const rows = parseCsvText(text);
    return {
      fileName: file.name,
      fileSha256,
      sheets: [{ name: "", rows, hyperlinks: {} }],
    };
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const sheets: ParsedSheet[] = [];
  for (const ws of wb.worksheets) {
    const rows: SheetRow[] = [];
    const hyperlinks: Record<string, string> = {};
    const maxCols = Math.min(ws.columnCount, 120);

    for (let r = 1; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const cells: CellValue[] = [];
      let anyNonNull = false;
      for (let c = 1; c <= maxCols; c += 1) {
        const { value, hyperlink } = extractExcelCellValue(row.getCell(c));
        cells.push(value);
        if (value !== null && String(value).trim() !== "") {
          anyNonNull = true;
        }
        if (hyperlink) {
          hyperlinks[`${r},${c}`] = hyperlink;
        }
      }
      if (anyNonNull) {
        rows.push([r, cells]);
      }
    }

    sheets.push({
      name: ws.name,
      rows,
      hyperlinks,
    });
  }

  return {
    fileName: file.name,
    fileSha256,
    sheets,
  };
}
