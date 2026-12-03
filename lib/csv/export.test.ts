import { describe, expect, it } from "vitest";
import { formatCsvRow, sanitizeCsvCell } from "./export";

describe("CSV formula-injection neutralization (FR-REPT-4)", () => {
  it("prefixes dangerous leading characters with single quote", () => {
    expect(sanitizeCsvCell("=cmd|' /C calc'!A0")).toBe("'=cmd|' /C calc'!A0");
    expect(sanitizeCsvCell("+123456")).toBe("'+123456");
    expect(sanitizeCsvCell("-1+1")).toBe("'-1+1");
    expect(sanitizeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(sanitizeCsvCell("\tfoo")).toBe("'\tfoo");
    expect(sanitizeCsvCell("\rbar")).toBe("\"\'\rbar\"");
  });

  it("quotes cells containing commas, quotes, or newlines per RFC 4180", () => {
    expect(sanitizeCsvCell('Acme, "Inc."')).toBe('"Acme, ""Inc."""');
    expect(formatCsvRow(["Ali Khan", "=HYPERLINK()", null])).toBe(
      "Ali Khan,'=HYPERLINK(),\r\n",
    );
  });
});
