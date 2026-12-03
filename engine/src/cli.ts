#!/usr/bin/env node
import { existsSync } from "node:fs";
import path from "node:path";
import { build } from "./build.js";

function arg(name: string, def?: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : def;
}

if (process.argv.includes("--help") || !arg("uploads")) {
  console.log(`Usage: lead-engine --uploads <folder with .xlsx/.csv> [--root <project root>] [--out <output folder>] [--as-of YYYY-MM-DD]
  --root     folder that contains json-mapping/   (default: found automatically, the folder above engine/)
  --out      where normalized/ and reports/ are written (default: <root>/data/engine-output)`);
  process.exit(arg("uploads") ? 0 : 2);
}
function findRoot(): string {
  let dir = import.meta.dirname;
  for (let i = 0; i < 6; i++, dir = path.dirname(dir)) if (existsSync(path.join(dir, "json-mapping"))) return dir;
  return path.resolve(process.cwd(), "..");
}
const root = path.resolve(arg("root") ?? findRoot());
const out = path.resolve(arg("out", path.join(root, "data/engine-output"))!);
const res = await build({ root, uploads: path.resolve(arg("uploads")!), out, asOf: arg("as-of") });
for (const s of res.summary) console.log(`${String(s.mapping).padEnd(34)}${String(s.file).slice(0, 34).padEnd(36)}${String(s.rows).padStart(5)}${String(s.leads).padStart(6)}${String(s.skipped).padStart(5)}${String(s.schema_errors).padStart(4)}  ${JSON.stringify(s.unmapped)}`);
console.log(`TOTAL rows->leads ${res.leads.length}  unique ${res.register.length}  conflicts ${res.conflicts.length}  name-review ${res.review.length}  problems ${res.problems.length}`);
if (res.problems.length) console.log("problems:", JSON.stringify(res.problems, null, 1));
process.exit(res.problems.length ? 1 : 0);
