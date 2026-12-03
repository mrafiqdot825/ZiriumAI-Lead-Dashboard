import { describe, expect, it } from "vitest";
import {
  buildLeadWhereClause,
  buildSortAndCursorSql,
  decodeLeadCursor,
  encodeLeadCursor,
  leadFilterQuerySchema,
  parseLeadFields,
} from "./filters";

describe("lead filter builder and keyset cursor", () => {
  it("accepts all 4 indexed sorts and rejects unindexed sorts", () => {
    for (const sort of ["-id", "next_follow_up_on", "-last_activity_at", "full_name_norm"]) {
      const parsed = leadFilterQuerySchema.safeParse({ sort });
      expect(parsed.success).toBe(true);
    }
    const invalid = leadFilterQuerySchema.safeParse({ sort: "company_name" });
    expect(invalid.success).toBe(false);
  });

  it("builds parameterized SQL for filters without interpolation", () => {
    const { whereSql, values } = buildLeadWhereClause({
      account: 7,
      country: "PK",
      tag: "parked",
      needs_review: true,
      q: "ali",
    });
    expect(whereSql).toContain("l.deleted_at is null");
    expect(whereSql).toContain("l.account_id = $1");
    expect(whereSql).toContain("l.country_iso2 = $2");
    expect(whereSql).toContain("t.name = $3");
    expect(whereSql).toContain("l.needs_review = $4");
    expect(values).toEqual([7, "PK", "parked", true, "%ali%"]);
  });

  it("encodes and validates keyset cursors per sort mode", () => {
    const cursor = encodeLeadCursor("-id", 1040);
    expect(decodeLeadCursor(cursor, "-id")).toEqual({ s: "-id", id: 1040 });
    expect(decodeLeadCursor(cursor, "full_name_norm")).toBeNull();

    const values: unknown[] = [];
    const { cursorSql, orderBySql } = buildSortAndCursorSql(
      "-id",
      decodeLeadCursor(cursor, "-id"),
      values,
    );
    expect(orderBySql).toBe("l.id desc");
    expect(cursorSql).toBe("l.id < $1");
    expect(values).toEqual([1040]);
  });

  it("validates fields allowlist", () => {
    expect(parseLeadFields("id,display_name,overall_status")).toEqual([
      "id",
      "display_name",
      "overall_status",
    ]);
    expect(parseLeadFields("id,password_hash")).toBeNull();
  });
});
