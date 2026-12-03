import type { Config } from "./config.js";
import { closeMatch, isDigits, isoDate, isoDateTime, validDate, weekday } from "./py.js";

const MONTH_NAMES = ["january","february","march","april","may","june","july","august","september","october","november","december"];
export const MONTHS: Record<string, number> = {};
MONTH_NAMES.forEach((m, i) => (MONTHS[m] = i + 1));
MONTH_NAMES.forEach((m, i) => (MONTHS[m.slice(0, 3)] = i + 1));
MONTHS["sept"] = 9;
export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const FUZZY_MONTHS = Object.keys(MONTHS).filter((k) => k.length > 3);

export function fixMonth(tok: string, cutoff = 0.75): number | null {
  const t = tok.toLowerCase().replace(/^[.,]+|[.,]+$/g, "").trim();
  if (t in MONTHS) return MONTHS[t];
  const m = closeMatch(t, FUZZY_MONTHS, cutoff);
  return m ? MONTHS[m] : null;
}

export type DateResult = [string | null, string[]];

/** Same rules as the Python engine: ISO, d/m/y (day first by default), month names, typo repair, weekday check. */
export function parseDate(v: unknown, cfg: Config, dayfirst = true): DateResult {
  const notes: string[] = [];
  if (v === null || v === undefined) return [null, notes];
  if (v instanceof Date) return [isoDateTime(v).slice(0, 10), notes];
  let s = String(v).trim();
  s = s.replace(/\(.*?\)/g, " ");
  let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    return validDate(y, mo, d) ? [isoDate(y, mo, d), notes] : [null, notes];
  }
  m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(s);
  if (m) {
    const [a, b, y] = [+m[1], +m[2], +m[3]];
    const [d, mo] = dayfirst ? [a, b] : [b, a];
    return validDate(y, mo, d) ? [isoDate(y, mo, d), notes] : [null, notes];
  }
  let wd: number | null = null;
  const cleaned = s.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1");
  const toks = cleaned.match(/[A-Za-z]+|\d+/g) ?? [];
  let day: number | null = null;
  let month: number | null = null;
  let year: number | null = null;
  for (const t of toks) {
    const tl = t.toLowerCase();
    if (isDigits(t)) {
      if (t.length === 4) year = parseInt(t, 10);
      else if (day === null && parseInt(t, 10) >= 1 && parseInt(t, 10) <= 31) day = parseInt(t, 10);
    } else if (tl in MONTHS) {
      month = month || MONTHS[tl];
    } else if (tl.length >= 3 && WEEKDAYS.includes(tl.slice(0, 3))) {
      wd = WEEKDAYS.indexOf(tl.slice(0, 3));
    } else if (tl.length >= 4) {
      const mo = fixMonth(tl, cfg.rules.dates.month_typo_cutoff);
      if (mo && month === null) {
        month = mo;
        notes.push(`month_typo_repaired:${t}`);
      }
    }
  }
  if (day && month && year) {
    if (!validDate(year, month, day)) return [null, notes];
    const w = weekday(year, month, day);
    if (wd !== null && w !== wd) notes.push(`weekday_mismatch:${WEEKDAYS[wd]}!=${WEEKDAYS[w]}`);
    return [isoDate(year, month, day), notes];
  }
  return [null, notes];
}

/** Whole days between an ISO date and the config "as of" date (positive = in the future). */
export function daysAfterAsOf(iso: string, cfg: Config): number {
  const [y, m, d] = iso.split("-").map(Number);
  const a = Date.UTC(2000, m - 1, d);
  const t = new Date(a);
  t.setUTCFullYear(y);
  const b = new Date(Date.UTC(2000, cfg.asOf.m - 1, cfg.asOf.d));
  b.setUTCFullYear(cfg.asOf.y);
  return Math.round((t.getTime() - b.getTime()) / 86400000);
}
