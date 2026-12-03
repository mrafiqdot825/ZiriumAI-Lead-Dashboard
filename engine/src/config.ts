import { readFileSync } from "node:fs";
import path from "node:path";
import type { Dict } from "./py.js";

export function readJson<T = Dict>(p: string): T {
  return JSON.parse(readFileSync(p, "utf8")) as T;
}

/** Rulebook = everything in <root>/json-mapping/config. Edit those JSON files, not code. */
export class Config {
  readonly root: string;
  readonly jsonDir: string;
  status: Dict;
  country: Dict;
  rules: Dict;
  aliases: Dict;
  genericLocalParts: Set<string>;
  statusOrder: Record<string, number> = {};
  statusKind: Record<string, string> = {};
  nullTokens: Set<string>;
  /** "today" for sanity checks such as dates far in the future */
  asOf: { y: number; m: number; d: number };

  constructor(root: string, asOf = "2026-11-30") {
    this.root = path.resolve(root);
    this.jsonDir = path.join(this.root, "json-mapping");
    const c = path.join(this.jsonDir, "config");
    this.status = readJson(path.join(c, "status_map.json"));
    this.country = readJson(path.join(c, "country_map.json"));
    this.rules = readJson(path.join(c, "value_rules.json"));
    this.aliases = readJson(path.join(c, "field_aliases.json"));
    this.genericLocalParts = new Set(this.rules.email.generic_local_parts);
    for (const s of this.status.canonical) {
      this.statusOrder[s.id] = s.order;
      this.statusKind[s.id] = s.kind;
    }
    this.nullTokens = new Set(this.rules.null_tokens);
    const [y, m, d] = asOf.split("-").map(Number);
    this.asOf = { y, m, d };
  }
}
