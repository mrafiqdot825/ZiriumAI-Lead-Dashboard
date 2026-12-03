/**
 * Small helpers that make JavaScript behave like the Python reference engine
 * (string conversion, regex flags, difflib fuzzy matching, URL handling).
 * Keeping these in one file means the rest of the engine reads like the Python one.
 */

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Dict = Record<string, any>;

/** Python `str(v)` for the value types a spreadsheet cell can hold. */
export function pyStr(v: unknown): string {
  if (v === null || v === undefined) return "None";
  if (v instanceof Date) return isoDateTime(v).replace("T", " ");
  if (typeof v === "boolean") return v ? "True" : "False";
  return String(v);
}

/** Python datetime.isoformat() (no fractional part when it is zero). */
export function isoDateTime(d: Date): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(d.getUTCFullYear(), 4)}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

export function isoDate(y: number, m: number, d: number): string {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${p(y, 4)}-${p(m)}-${p(d)}`;
}

/** Valid calendar date? (Python datetime.date raises ValueError otherwise.) */
export function validDate(y: number, m: number, d: number): boolean {
  if (y < 1 || y > 9999 || m < 1 || m > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCFullYear(y); // years < 100 are mapped to 19xx by Date.UTC
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Monday = 0 ... Sunday = 6 (Python date.weekday()). */
export function weekday(y: number, m: number, d: number): number {
  const dt = new Date(Date.UTC(2000, m - 1, d));
  dt.setUTCFullYear(y);
  return (dt.getUTCDay() + 6) % 7;
}

/** Python `re` pattern (with optional leading (?i)) -> JS RegExp. Unicode-aware like Python 3. */
export function pyRegex(pattern: string, extraFlags = ""): RegExp {
  let flags = "u" + extraFlags;
  let p = pattern;
  const m = /^\(\?([a-z]+)\)/.exec(p);
  if (m) {
    p = p.slice(m[0].length);
    if (m[1].includes("i") && !flags.includes("i")) flags += "i";
    if (m[1].includes("s") && !flags.includes("s")) flags += "s";
    if (m[1].includes("m") && !flags.includes("m")) flags += "m";
  }
  return new RegExp(p, [...new Set(flags)].join(""));
}

const NKEY_STRIP = /[^\p{L}\p{N}]+/gu;
/** Normalised comparison key: NFKC, lower-case, only letters and digits. */
export function nkey(s: unknown): string {
  return pyStr(s).normalize("NFKC").toLowerCase().replace(NKEY_STRIP, "");
}

/** Python str.title() */
export function pyTitle(s: string): string {
  let out = "";
  let prevLetter = false;
  for (const ch of s) {
    const isL = /\p{L}/u.test(ch);
    out += isL ? (prevLetter ? ch.toLowerCase() : ch.toUpperCase()) : ch;
    prevLetter = isL;
  }
  return out;
}

export function isLower(s: string): boolean {
  return s !== s.toUpperCase() && s === s.toLowerCase();
}

/** Python str.strip(chars) */
export function stripChars(s: string, chars: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && chars.includes(s[a])) a++;
  while (b > a && chars.includes(s[b - 1])) b--;
  return s.slice(a, b);
}

/** Python `str.isdigit()` for ASCII-ish tokens produced by /\d+/ */
export function isDigits(s: string): boolean {
  return /^\d+$/.test(s);
}

// ---------------------------------------------------------------- difflib
/** Port of difflib.SequenceMatcher(None, a, b).ratio() (autojunk irrelevant for short strings). */
export function seqRatio(a: string, b: string): number {
  const matches = matchingBlocksTotal(a, b);
  const total = a.length + b.length;
  return total === 0 ? 1 : (2 * matches) / total;
}

function longestMatch(a: string, b: string, alo: number, ahi: number, blo: number, bhi: number): [number, number, number] {
  const b2j = new Map<string, number[]>();
  for (let j = 0; j < b.length; j++) {
    const arr = b2j.get(b[j]);
    if (arr) arr.push(j);
    else b2j.set(b[j], [j]);
  }
  let besti = alo;
  let bestj = blo;
  let bestsize = 0;
  let j2len = new Map<number, number>();
  for (let i = alo; i < ahi; i++) {
    const newj2len = new Map<number, number>();
    for (const j of b2j.get(a[i]) ?? []) {
      if (j < blo) continue;
      if (j >= bhi) break;
      const k = (j2len.get(j - 1) ?? 0) + 1;
      newj2len.set(j, k);
      if (k > bestsize) {
        besti = i - k + 1;
        bestj = j - k + 1;
        bestsize = k;
      }
    }
    j2len = newj2len;
  }
  // extend with equal elements on both sides (no junk, so nothing to extend); kept identical to difflib semantics
  return [besti, bestj, bestsize];
}

function matchingBlocksTotal(a: string, b: string): number {
  const queue: [number, number, number, number][] = [[0, a.length, 0, b.length]];
  let total = 0;
  while (queue.length) {
    const [alo, ahi, blo, bhi] = queue.pop()!;
    const [i, j, k] = longestMatch(a, b, alo, ahi, blo, bhi);
    if (k) {
      total += k;
      if (alo < i && blo < j) queue.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
    }
  }
  return total;
}

/** difflib.get_close_matches(word, possibilities, n=1, cutoff). Ties: highest score, then greatest string. */
export function closeMatch(word: string, possibilities: string[], cutoff: number): string | null {
  let best: [number, string] | null = null;
  for (const x of possibilities) {
    const s = seqRatio(x, word) ; // difflib sets seq2=word, seq1=x
    if (s >= cutoff && (best === null || s > best[0] || (s === best[0] && x > best[1]))) best = [s, x];
  }
  return best ? best[1] : null;
}

// ---------------------------------------------------------------- URLs
export interface Parsed {
  scheme: string;
  netloc: string;
  path: string;
  query: string;
}

/** urllib.parse.urlparse (params/fragment are dropped by the callers anyway). */
export function urlparse(u: string): Parsed {
  let rest = u;
  let scheme = "";
  const sm = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(rest);
  if (sm && !/^\d+$/.test(rest.slice(sm[0].length).split(/[/?#]/)[0] ?? "x")) {
    scheme = sm[1].toLowerCase();
    rest = rest.slice(sm[0].length);
  }
  let netloc = "";
  if (rest.startsWith("//")) {
    const end = rest.slice(2).search(/[/?#]/);
    netloc = end === -1 ? rest.slice(2) : rest.slice(2, 2 + end);
    rest = end === -1 ? "" : rest.slice(2 + end);
  }
  const hash = rest.indexOf("#");
  if (hash !== -1) rest = rest.slice(0, hash);
  let query = "";
  const q = rest.indexOf("?");
  if (q !== -1) {
    query = rest.slice(q + 1);
    rest = rest.slice(0, q);
  }
  return { scheme, netloc, path: rest, query };
}

export function unquotePlus(s: string): string {
  const t = s.replace(/\+/g, " ");
  try {
    return decodeURIComponent(t);
  } catch {
    return t;
  }
}

/** Python urllib.parse.quote_plus (safe = '') */
export function quotePlus(s: string): string {
  return encodeURIComponent(s)
    .replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())
    .replace(/%20/g, "+")
    .replace(/~/g, "~");
}

export function parseQsl(q: string): [string, string][] {
  if (!q) return [];
  return q
    .split(/[&;]/)
    .filter((p) => p !== "")
    .map((p) => {
      const i = p.indexOf("=");
      return i === -1 ? [unquotePlus(p), ""] : [unquotePlus(p.slice(0, i)), unquotePlus(p.slice(i + 1))];
    }) as [string, string][];
}

export function urlencode(pairs: [string, string][]): string {
  return pairs.map(([k, v]) => `${quotePlus(k)}=${quotePlus(v)}`).join("&");
}

export function urlunparse(scheme: string, netloc: string, path: string, query: string): string {
  let url = path;
  if (netloc || (scheme && !path.startsWith("//") && false)) {
    if (url && !url.startsWith("/")) url = "/" + url;
    url = "//" + netloc + url;
  }
  if (scheme) url = scheme + ":" + url;
  if (query) url += "?" + query;
  return url;
}

/** Python hashlib.sha1(text).hexdigest()[:n] */
import { createHash } from "node:crypto";
export function digest(text: string, length: number): string {
  return createHash("sha1").update(text, "utf8").digest("hex").slice(0, length);
}

/** unicodedata.normalize("NFKD") + lower + non [a-z0-9] -> "-" */
export function slugName(s: unknown): string {
  return pyStr(s)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function colLetter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}
