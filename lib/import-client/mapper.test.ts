import { describe, expect, it } from "vitest";
import {
  autoMapColumns,
  detectHeaderRow,
  transformSheetToLeads,
} from "./mapper";
import { parseCsvText, type ParsedSheet } from "./parse-file";

describe("browser import parser and rulebook mapper", () => {
  it("detects row-2 headers, parses date banners with typos, and surfaces unknown statuses without guessing", () => {
    const csv = [
      "Weekly LinkedIn Export,,,,,,,",
      "#,Lead's Name,Profile Link,Region,Status,Email,Phone,Comments",
      "Friday, 18th Sepetember 2026,,,,,,,",
      "1,Ali Khan,https://www.linkedin.com/in/alikhan,Pakistan,Request Sent,ali@acme.com,0300 9818789,Interested",
      "2,Sara Noor,https://www.linkedin.com/in/saranoor,UAE,Free Message,info@company.com,+971501234567,Check later",
    ].join("\r\n");

    const rows = parseCsvText(csv);
    // Row 3 has comma inside date banner in naive CSV, so test explicit ParsedSheet for banner row:
    const sheet: ParsedSheet = {
      name: "Wahaj LinkedIn",
      rows: [
        rows[0],
        rows[1],
        [3, ["Friday, 18th Sepetember 2026", null, null, null, null, null, null, null]],
        rows[3],
        rows[4],
      ],
      hyperlinks: {},
    };

    const headerRow = detectHeaderRow(sheet);
    expect(headerRow).toBe(2);

    const assignments = autoMapColumns(sheet, headerRow, null);
    const result = transformSheetToLeads({
      fileName: "Shagufta.xlsx",
      sourceListName: "Shagufta - Wahaj",
      sheet,
      headerRow,
      assignments,
      useDateBanners: true,
    });

    expect(result.bannersFound).toEqual([
      { row: 3, raw: "Friday, 18th Sepetember 2026", isoDate: "2026-09-18" },
    ]);
    expect(result.leads).toHaveLength(2);
    // "Free Message" must NEVER be guessed — surfaced in unknownStatuses
    expect(result.unknownStatuses).toEqual([{ raw: "Free Message", count: 1 }]);

    const first = result.previewRows[0].cleaned;
    expect(first.display_name).toBe("Ali Khan");
    expect(first.linkedin_slug).toBe("alikhan");
    expect(first.country_iso2).toBe("PK");
    expect(first.phone).toBe("+923009818789");
    expect(first.status).toBe("requested");
    expect(first.date_contacted).toBe("2026-09-18");

    // Generic email flagged
    const second = result.previewRows[1].cleaned;
    expect(second.flags).toContain("email_generic");
    expect(second.status).toBeNull();
    expect(second.status_raw).toBe("Free Message");
  });
});
