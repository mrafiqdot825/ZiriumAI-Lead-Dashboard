/**
 * Run every mapping on the uploaded files -> normalized leads, reports and the de-duplicated register preview.
 * Same outputs as reference-python/tools/build_all.py.
 */
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import _addFormats from "ajv-formats";
import { Config, readJson } from "./config.js";
import { fingerprintScore, parseWeeklyReport, runMapping, type Lead } from "./engine.js";
import { pyRegex, type Dict } from "./py.js";
import { buildRegister } from "./register.js";
import { Sheet } from "./sheet.js";

export interface BuildOptions {
  root: string; // project root (contains json-mapping/)
  uploads: string; // folder with the raw .xlsx/.csv files
  out: string; // where to write normalized/ and reports/
  asOf?: string;
}
export interface BuildResult {
  leads: Lead[];
  register: Dict[];
  conflicts: Dict[];
  review: Dict[];
  reports: Dict[];
  problems: Dict[];
  summary: Dict[];
  unresolved: Record<string, Record<string, number>>;
  flagCounts: Record<string, number>;
}

function writeJson(file: string, obj: unknown, indent = 1): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(obj, null, indent) + "\n", "utf8");
}

const mostCommon = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]));

export async function build(opt: BuildOptions): Promise<BuildResult> {
  const cfg = new Config(opt.root, opt.asOf);
  const fmt = path.join(cfg.jsonDir, "format");
  const ajv = new Ajv2020({ allErrors: false, strict: false });
  const addFormats = ((_addFormats as unknown as { default?: typeof _addFormats }).default ?? _addFormats) as unknown as (a: Ajv2020) => void;
  addFormats(ajv);
  const validateLead = ajv.compile<Dict>(readJson(path.join(fmt, "lead.schema.json")));
  const validateMapping = ajv.compile<Dict>(readJson(path.join(fmt, "mapping.schema.json")));

  const files = readdirSync(opt.uploads).sort();
  const mapDir = path.join(cfg.jsonDir, "mappings");
  const mappingFiles = readdirSync(mapDir).filter((f) => f.endsWith(".mapping.json")).sort();

  const all: Lead[] = [];
  const reports: Dict[] = [];
  const problems: Dict[] = [];
  const summary: Dict[] = [];
  const unresolved: Record<string, Record<string, number>> = {};

  for (const mf of mappingFiles) {
    const mapping: Dict = readJson(path.join(mapDir, mf));
    if (!(validateMapping(mapping) as boolean)) {
      problems.push({ mapping: mapping.mapping_id ?? mf, problem: "mapping file invalid: " + ajv.errorsText(validateMapping.errors) });
      continue;
    }
    const rx = pyRegex(mapping.match.file_name_regex);
    const file = files.find((f) => rx.test(f));
    if (!file) {
      problems.push({ mapping: mapping.mapping_id, problem: "source file not found" });
      continue;
    }
    const full = path.join(opt.uploads, file);
    try {
      let res;
      if (mapping.kind === "activity_report") {
        const activity = await parseWeeklyReport(cfg, full, mapping.match.sheet_name);
        writeJson(path.join(opt.out, "normalized/weekly_report.activity.json"), activity, 2);
        res = await runMapping(cfg, mapping, full);
        res.report.activity_blocks = activity.blocks.length;
      } else {
        res = await runMapping(cfg, mapping, full);
      }
      const { report, leads } = res;
      if (!mapping.layout.headerless) {
        const score = fingerprintScore(mapping, await Sheet.open(full, mapping.match.sheet_name));
        report.fingerprint_score = Math.round(score * 100) / 100;
        if (score < mapping.match.min_fingerprint_ratio) problems.push({ mapping: mapping.mapping_id, problem: `header fingerprint ${score.toFixed(2)} below threshold` });
      }
      let bad = 0;
      for (const lead of leads) {
        if (!(validateLead(lead) as boolean)) {
          bad++;
          if (bad <= 3)
            problems.push({ mapping: mapping.mapping_id, row: lead.provenance.source_row, problem: (ajv.errorsText(validateLead.errors) ?? "").slice(0, 200) });
        }
      }
      report.schema_errors = bad;
      report.unmapped_columns_with_data = [...report.unmapped_columns, ...report.unnamed_columns_with_data];
      delete report.unmapped_columns;
      delete report.unnamed_columns_with_data;
      writeJson(path.join(opt.out, `normalized/${mapping.mapping_id}.leads.json`), leads);
      for (const [kind, vals] of Object.entries(report.unresolved as Record<string, Record<string, number>>)) {
        unresolved[kind] ??= {};
        for (const [k, n] of Object.entries(vals)) unresolved[kind][k] = (unresolved[kind][k] ?? 0) + n;
      }
      all.push(...leads);
      reports.push(report);
      summary.push({
        mapping: mapping.mapping_id,
        file,
        rows: report.rows_seen,
        leads: leads.length,
        skipped: Object.values(report.skipped as Record<string, number>).reduce((a, b) => a + b, 0),
        schema_errors: bad,
        unmapped: report.unmapped_columns_with_data,
      });
    } catch (exc) {
      // one broken mapping must not hide the others
      problems.push({ mapping: mapping.mapping_id, problem: `run failed: ${(exc as Error).message}` });
    }
  }

  const { register, conflicts, review } = buildRegister(cfg, all);
  const flagCounts: Record<string, number> = {};
  for (const l of all) for (const f of l.flags) flagCounts[f] = (flagCounts[f] ?? 0) + 1;

  writeJson(path.join(opt.out, "reports/dedupe_preview.json"), {
    total_rows_after_mapping: all.length,
    unique_by_strong_key: register.length,
    conflicts,
    name_only_review_candidates: review.length,
    review_list: review.slice(0, 300),
  });
  writeJson(path.join(opt.out, "reports/mapping_runs.json"), reports);
  writeJson(path.join(opt.out, "reports/unresolved_values.json"), Object.fromEntries(Object.entries(unresolved).map(([k, v]) => [k, mostCommon(v)])));
  writeJson(path.join(opt.out, "reports/problems.json"), problems);
  writeJson(path.join(opt.out, "reports/flag_counts.json"), mostCommon(flagCounts));
  writeJson(path.join(opt.out, "register_preview.json"), register.map((e) => e.record));
  return { leads: all, register, conflicts, review, reports, problems, summary, unresolved, flagCounts };
}
