import type { Config } from "./config.js";
import type { Dict } from "./py.js";

/** Working state for ONE row while its columns are being transformed. */
export class Ctx {
  rec: Dict = {};
  flags: string[] = [];
  unresolved: [string, string][] = [];
  constructor(
    readonly cfg: Config,
    readonly mapping: Dict,
  ) {}

  flag(f: string): void {
    if (!this.flags.includes(f)) this.flags.push(f);
  }

  get(p: string, def: unknown = undefined): any {
    let d: any = this.rec;
    for (const part of p.split(".")) {
      if (d === null || typeof d !== "object" || Array.isArray(d) || !(part in d)) return def;
      d = d[part];
    }
    return d;
  }

  /** Write a value; an existing different value is kept and flagged as a conflict (unless overwrite). */
  set(p: string, value: unknown, overwrite = false): void {
    if (value === null || value === undefined || value === "") return;
    let d: any = this.rec;
    const parts = p.split(".");
    for (const part of parts.slice(0, -1)) {
      if (!(part in d)) d[part] = {};
      d = d[part];
    }
    const last = parts[parts.length - 1];
    const cur = d[last];
    if (cur !== undefined && cur !== null && !overwrite) {
      if (!deepEq(cur, value)) this.flag(`conflict_in_row:${p}`);
      return;
    }
    d[last] = value;
  }

  add(p: string, value: unknown): void {
    if (value === null || value === undefined || value === "") return;
    let d: any = this.rec;
    const parts = p.split(".");
    for (const part of parts.slice(0, -1)) {
      if (!(part in d)) d[part] = {};
      d = d[part];
    }
    const last = parts[parts.length - 1];
    if (!(last in d)) d[last] = [];
    if (!d[last].some((x: unknown) => deepEq(x, value))) d[last].push(value);
  }

  get country(): string | undefined {
    return this.rec.country_iso2 || this.mapping.defaults?.fields?.country_iso2 || undefined;
  }
}

export function deepEq(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
