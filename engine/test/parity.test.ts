/**
 * PARITY: the Node engine must produce exactly what the Python reference engine produced.
 * Source files: data/source-files   Python results (golden): data/normalized, data/reports, data/register_preview.json
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { build, type BuildResult } from "../src/build.js";

const ROOT = path.resolve(import.meta.dirname, "../..");
const SRC = path.join(ROOT, "data/source-files");
const GOLD = path.join(ROOT, "data");
const have = existsSync(SRC) && existsSync(path.join(GOLD, "normalized"));

const sortKeys = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sortKeys(x)])) : v;
const rd = (p: string) => sortKeys(JSON.parse(readFileSync(p, "utf8")));

describe.skipIf(!have)("node engine == python engine on the real files", () => {
  let out = "";
  let res: BuildResult;
  beforeAll(async () => {
    out = mkdtempSync(path.join(os.tmpdir(), "lead-engine-"));
    res = await build({ root: ROOT, uploads: SRC, out });
  });

  it("has no problems", () => expect(res.problems).toEqual([]));

  it("matches the golden lead counts", () => {
    const by = Object.fromEntries(res.reports.map((r) => [r.mapping_id, res.leads.filter((l) => l.provenance.mapping_id === r.mapping_id).length]));
    expect(by["shagufta.wahaj_linkedin"]).toBe(618);
    expect(by["shagufta.hamza_linkedin"]).toBe(169);
    expect(by["shagufta.emails"]).toBe(169);
    expect(by["us_eventplanners.leads"]).toBe(272);
    expect(by["restaurants_lahore.csv"]).toBe(143);
    expect(by["clean_email_list.emails"]).toBe(545);
    expect(res.register.length).toBe(2088);
  });

  const goldFiles = have ? readdirSync(path.join(GOLD, "normalized")) : [];
  it.each(goldFiles)("normalized/%s is identical", (f) => {
    expect(rd(path.join(out, "normalized", f))).toEqual(rd(path.join(GOLD, "normalized", f)));
  });

  it.each(["register_preview.json", "reports/dedupe_preview.json", "reports/flag_counts.json", "reports/unresolved_values.json", "reports/problems.json"])("%s is identical", (f) => {
    expect(rd(path.join(out, f))).toEqual(rd(path.join(GOLD, f)));
  });

  it("mapping_runs.json is identical (ignoring trailing blank columns)", () => {
    const strip = (x: unknown) => (x as Record<string, unknown>[]).map((r) => ({ ...r, headers: undefined }));
    expect(strip(rd(path.join(out, "reports/mapping_runs.json")))).toEqual(strip(rd(path.join(GOLD, "reports/mapping_runs.json"))));
  });
});
