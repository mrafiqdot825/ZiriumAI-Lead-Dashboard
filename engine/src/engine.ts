/**
 * Rule-based import engine (no AI). Source file + mapping JSON -> normalized leads.
 * Port of reference-python/tools/engine.py - same rules, same output.
 */
import path from "node:path";
import { Config } from "./config.js";
import { Ctx } from "./ctx.js";
import { daysAfterAsOf, parseDate, WEEKDAYS } from "./dates.js";
import { colLetter, digest, nkey, pyRegex, pyStr, pyTitle, slugName, type Dict } from "./py.js";
import { Sheet, type Cell } from "./sheet.js";
import { t_int, TRANSFORMS } from "./transforms.js";

export type Lead = Dict;

const NBSP = / /g;
const ZWSP = /​/g;

export function nz(v: unknown): boolean {
  return v !== null && v !== undefined && pyStr(v).replace(NBSP, " ").trim() !== "";
}

/** Trim, collapse whitespace, turn "n/a"-style tokens into null. Dates/booleans pass through untouched. */
export function cleanText(v: Cell | undefined, cfg: Config): string | boolean | Date | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date || typeof v === "boolean") return v;
  const s = pyStr(v).replace(NBSP, " ").replace(ZWSP, "").trim().replace(/[ \t\r\n]+/g, " ");
  return cfg.nullTokens.has(s.toLowerCase()) ? null : s;
}

// ------------------------------------------------------------------ layout helpers
export function getHeaderMap(mapping: Dict, sheet: Sheet): { headers: string[]; headerRow: number | null } {
  const lay = mapping.layout;
  const maxc = Math.max(0, ...sheet.rows.map(([, r]) => r.length));
  if (lay.headerless) return { headers: Array.from({ length: maxc }, (_, i) => `col:${colLetter(i + 1)}`), headerRow: null };
  const hr: number = lay.header_row;
  const found = sheet.rows.find(([n]) => n === hr);
  if (!found) throw new Error(`header row ${hr} missing`);
  const cells = found[1];
  const renames: Record<string, string> = {};
  for (const [k, v] of Object.entries(mapping.header_renames ?? {})) renames[nkey(k)] = v as string;
  const out: string[] = [];
  for (let i = 0; i < maxc; i++) {
    const c = i < cells.length ? cells[i] : null;
    let h: string | null = nz(c) ? pyStr(c).trim() : null;
    if (h !== null && nkey(h) in renames) h = renames[nkey(h)];
    out.push(h ? h : `col:${colLetter(i + 1)}`);
  }
  return { headers: out, headerRow: hr };
}

export function fingerprintScore(mapping: Dict, sheet: Sheet): number {
  const fp = (mapping.match.header_fingerprint as string[]).map(nkey);
  if (!fp.length) return 0;
  let headers: string[];
  try {
    headers = getHeaderMap(mapping, sheet).headers;
  } catch {
    return 0; // header row missing in this sheet -> cannot match this mapping
  }
  const hs = new Set(headers.map(nkey));
  return fp.filter((x) => hs.has(x)).length / fp.length;
}

function rowRuleHits(rule: Dict, byHdr: Map<string, Cell>): boolean {
  const c = rule.if;
  const g = (h: string) => byHdr.get(nkey(h));
  if ("all_blank" in c && !(c.all_blank as string[]).every((h) => !nz(g(h)))) return false;
  if ("any_blank" in c && !(c.any_blank as string[]).some((h) => !nz(g(h)))) return false;
  for (const [h, pre] of Object.entries(c.starts_with ?? {})) {
    if (!(nz(g(h)) && pyStr(g(h)).trim().toLowerCase().startsWith((pre as string).toLowerCase()))) return false;
  }
  return Object.entries(c.matches ?? {}).every(([h, rx]) => nz(g(h)) && pyRegex(rx as string).test(pyStr(g(h))));
}

const countInc = (o: Record<string, number>, k: string) => (o[k] = (o[k] ?? 0) + 1);

// ------------------------------------------------------------------ main mapping run
export async function runMapping(cfg: Config, mapping: Dict, file: string, sheetName?: string | null): Promise<{ leads: Lead[]; report: Dict }> {
  const needH = (mapping.columns as Dict[]).some((c) => c.use_hyperlink);
  const sheet = await Sheet.open(file, sheetName ?? mapping.match.sheet_name, needH);
  const { headers, headerRow: hr } = getHeaderMap(mapping, sheet);
  const lay = mapping.layout;
  const sm = lay.section_markers ?? { enabled: false };
  const firstData: number = lay.first_data_row || (hr ? hr + 1 : 1);
  const colIndex = new Map<string, number>();
  headers.forEach((h, i) => colIndex.set(nkey(h), i));
  const specByH = new Map<string, Dict>();
  for (const c of mapping.columns as Dict[]) specByH.set(nkey(c.source), c);
  const ign = new Map<string, Dict>();
  for (const c of mapping.ignore_columns as Dict[]) ign.set(nkey(c.source), c);
  const report: Dict = {
    mapping_id: mapping.mapping_id,
    source_file: path.basename(file),
    sheet: sheet.title,
    header_row: hr,
    headers,
    banners: [] as Dict[],
    markers: [] as Dict[],
    skipped: {} as Record<string, number>,
    flags: {} as Record<string, number>,
    unresolved: {} as Record<string, Record<string, number>>,
    unmapped_columns: [] as string[],
    unnamed_columns_with_data: [] as string[],
    rows_seen: 0,
    events: [] as Dict[],
  };
  for (const [rn, cells] of sheet.rows) {
    if (hr && rn < hr && cells.some(nz))
      report.banners.push({ row: rn, text: cells.filter(nz).map((c) => pyStr(c).trim()).join(" | ") });
  }
  const dataRows = sheet.rows.filter(([rn]) => rn >= firstData);
  headers.forEach((h, i) => {
    const k = nkey(h);
    const hasData = dataRows.some(([, cells]) => i < cells.length && nz(cells[i]));
    if (!specByH.has(k) && !ign.has(k) && hasData) (h.startsWith("col:") ? report.unnamed_columns_with_data : report.unmapped_columns).push(h);
  });
  if (mapping.kind !== "leads") {
    report.skipped = { ...report.skipped };
    return { leads: [], report };
  }

  const leads: Lead[] = [];
  let batchDate: string | null = null;
  let batchLabel: string | null = null;
  const order = [...(mapping.columns as Dict[])].sort((a, b) => (a.to === "country_iso2" ? 0 : 1) - (b.to === "country_iso2" ? 0 : 1));
  const defaults = mapping.defaults ?? {};
  const unresolvedAgg: Record<string, Record<string, number>> = {};

  for (const [rn, cells] of dataRows) {
    const vals = headers.map((_, i) => cleanText(i < cells.length ? cells[i] : null, cfg));
    const nonblank = cells.map((c, i) => (nz(c) ? i : -1)).filter((i) => i >= 0);
    if (!nonblank.length) continue;
    report.rows_seen += 1;
    // section marker rows (single non-numeric cell in first populated column)
    if (sm.enabled && nonblank.length === 1 && nonblank[0] <= (sm.max_marker_column_index ?? 0)) {
      const txt = pyStr(cells[nonblank[0]]).trim();
      if (!/^[\d.]+$/.test(txt)) {
        const [iso, notes] = parseDate(txt, cfg);
        const ev: Dict = { row: rn, text: txt, date: iso, notes };
        if (txt.toLowerCase().includes("limit")) {
          ev.kind = "linkedin_limit_event";
          report.events.push(ev);
          continue;
        }
        ev.kind = iso ? "date_banner" : "label";
        report.markers.push(ev);
        if (iso) batchDate = iso;
        batchLabel = txt;
        continue;
      }
    }
    const byHRaw = new Map<string, Cell>();
    headers.forEach((h, i) => byHRaw.set(nkey(h), i < cells.length ? cells[i] : null));
    let skip: Dict | null = null;
    for (const rule of mapping.row_rules ?? []) {
      if (rowRuleHits(rule, byHRaw)) {
        skip = rule;
        break;
      }
    }
    if (skip) {
      countInc(report.skipped, skip.reason);
      if (skip.action === "note") report.events.push({ row: rn, kind: "list_note", text: cells.filter(nz).map((c) => pyStr(c).trim()).join(" | ") });
      continue;
    }
    const ctx = new Ctx(cfg, mapping);
    for (const [k, v] of Object.entries(defaults.fields ?? {})) ctx.set(k, v);
    for (const t of defaults.tags ?? []) ctx.add("tags", t);
    for (const spec of order) {
      const k = nkey(spec.source);
      if (!colIndex.has(k)) continue;
      const idx = colIndex.get(k)!;
      let v: any = vals[idx];
      if (spec.use_hyperlink) {
        const hl = sheet.hyperlinks.get(`${rn},${idx + 1}`);
        if (hl) v = hl;
        else if (v !== null) ctx.flag("hyperlink_missing_used_cell_text");
      }
      if (v === null) continue;
      for (const vr of spec.value_rules ?? []) {
        if (pyRegex(vr.if_matches, "i").test(pyStr(v))) {
          if (vr.flag) ctx.flag(vr.flag);
          if (vr.action === "null") {
            v = null;
            break;
          }
        }
      }
      if (v === null) continue;
      for (const tname of (spec.transforms ?? ["text"]) as string[]) {
        const i = tname.indexOf(":");
        const name = i === -1 ? tname : tname.slice(0, i);
        const arg = i === -1 ? null : tname.slice(i + 1);
        const fn = TRANSFORMS[name];
        if (!fn) throw new Error(`unknown transform '${name}' in mapping ${mapping.mapping_id}`);
        v = fn(v, ctx, arg || null);
        if (v === null || v === undefined) {
          v = null;
          break;
        }
      }
      if (v !== null) {
        if (spec.to === "tags") ctx.add("tags", v);
        else ctx.set(spec.to, v);
      }
    }
    if (batchLabel && ctx.rec._batch_label === undefined) ctx.rec._batch_label = batchLabel;
    if (batchDate && sm.enabled) {
      const tgt = sm.date_target;
      if (tgt && ctx.get(tgt) == null) {
        ctx.set(tgt, batchDate);
        if (tgt.startsWith("channels.")) ctx.set(tgt.slice(0, tgt.lastIndexOf(".")) + ".date_source", "section_banner");
      }
    }
    if (mapping.owner_account_from_owner && ctx.get("owner")) {
      if (ctx.get("channels.linkedin")) ctx.set("channels.linkedin.account", ctx.get("owner"));
    }
    const identityKeys = ["full_name", "first_name", "company_name", "company_linkedin_url", "linkedin_url", "email", "emails", "phones", "instagram_handle", "instagram_url", "facebook_url", "google_maps_url", "website"];
    if (!identityKeys.some((k) => k in ctx.rec)) {
      countInc(report.skipped, "row_has_no_identity");
      report.events.push({ row: rn, kind: "no_identity_row", text: "status only, no name / link / email / phone" });
      continue;
    }
    leads.push(finalize(cfg, mapping, ctx, path.basename(file), sheet.title, rn));
    for (const f of ctx.flags) countInc(report.flags, f);
    for (const [kind, raw] of ctx.unresolved) {
      unresolvedAgg[kind] ??= {};
      countInc(unresolvedAgg[kind], raw);
    }
  }
  report.unresolved = unresolvedAgg;
  return { leads, report };
}

// ------------------------------------------------------------------ finalize one lead
export function finalize(cfg: Config, mapping: Dict, ctx: Ctx, fname: string, sheetTitle: string | null, rn: number): Lead {
  const r = ctx.rec;
  const d = mapping.defaults ?? {};
  const batchLabel = r._batch_label ?? null;
  delete r._batch_label;
  const sourceList = r.source_list ?? null;
  delete r.source_list;
  if (r.full_name && !r.first_name) {
    const toks = String(r.full_name).match(/[\p{L}][\p{L}\p{N}_'’-]*/gu) ?? [];
    if (toks.length >= 2) r.first_name_guess = toks[0];
  }
  const phones: Dict[] = r.phones ?? [];
  for (const p of phones) {
    if (p.e164 && !r.phone_e164) r.phone_e164 = p.e164;
    if (p.e164 && p.is_whatsapp && !r.whatsapp_e164) r.whatsapp_e164 = p.e164;
    if (p.e164 && ctx.country && p.region && p.region !== ctx.country) ctx.flag("phone_country_differs_from_lead_country");
  }
  const em: string | undefined = r.email;
  if (em && r.website_domain) {
    const ed = em.split("@")[1];
    if (ed !== r.website_domain && !r.website_domain.endsWith("." + ed) && !ed.endsWith("." + r.website_domain) && !cfg.rules.email.free_providers.includes(ed))
      ctx.flag("email_domain_differs_from_website");
  }
  if (d.compute_no_website && !r.website) {
    r.tags ??= [];
    const add = ["no_website", ...(ctx.flags.includes("website_is_social_page") || ctx.flags.includes("website_is_third_party_page") ? ["social_or_third_party_page_only"] : [])];
    for (const t of add) if (!r.tags.includes(t)) r.tags.push(t);
  }
  const ln = r.full_name;
  let disp: string | null = ln || r.company_name || r.instagram_handle || null;
  if (!disp && r.linkedin_slug) {
    disp = pyTitle(String(r.linkedin_slug).replace(/-/g, " "));
    ctx.flag("name_missing_used_linkedin_slug");
  }
  if (!disp && r.company_linkedin_url) {
    disp = pyTitle(String(r.company_linkedin_url).split("/").pop()!.replace(/-/g, " "));
    ctx.flag("name_missing_used_company_linkedin_slug");
  }
  if (!disp && r.email) {
    disp = r.email;
    ctx.flag("name_missing_used_email");
  }
  if (!disp && phones.length) {
    disp = phones[0].e164 || phones[0].raw;
    ctx.flag("name_missing_used_phone");
  }
  r.display_name = disp || "(unnamed)";
  if (ln) r.lead_type = "person";
  else if (r.company_name) r.lead_type = "business";
  else if (r.first_name) r.lead_type = "person";
  else r.lead_type = d.lead_type_if_no_name ?? "unknown";
  if (r.lead_type === "unknown" || r.display_name === r.email) ctx.flag("needs_enrichment_no_name");
  if (r.email) {
    r.emails ??= [];
    if (!r.emails.includes(r.email)) r.emails.unshift(r.email);
  }
  const cps: string[] = [];
  if (r.linkedin_url) cps.push("linkedin");
  if (r.email) cps.push("email");
  if (phones.some((p) => p.e164 || p.national_digits)) cps.push("phone");
  if (r.whatsapp_e164) cps.push("whatsapp");
  if (r.instagram_handle || r.instagram_url) cps.push("instagram");
  if (r.facebook_url) cps.push("facebook");
  r.contact_points = cps;
  r.overall_status = overallStatus(cfg, r.channels ?? {});
  r.lead_key = leadKey(r);
  r.lead_id = "ld_" + digest(`${r.lead_key}|${mapping.mapping_id}|${rn}`, 12);
  r.flags = [...ctx.flags];
  r.provenance = {
    mapping_id: mapping.mapping_id,
    source_file: fname,
    source_sheet: sheetTitle,
    source_row: rn,
    source_list: sourceList,
    batch_label: batchLabel,
  };
  if (r.notes) r.notes = String(r.notes).trim();
  r.tags ??= [];
  return r;
}

export function overallStatus(cfg: Config, channels: Dict): string | null {
  let best: string | null = null;
  for (const v of Object.values(channels)) {
    const s = v.status;
    if (!s) continue;
    if (cfg.statusKind[s] === "closed_negative") return s;
    const o = cfg.statusOrder[s];
    if (o < 20 && (best === null || o > cfg.statusOrder[best])) best = s;
  }
  if (best === null) for (const v of Object.values(channels)) if (v.status) return v.status;
  return best;
}

export function leadKey(r: Dict): string {
  if (r.linkedin_slug && r.linkedin_url) return "li:" + r.linkedin_slug;
  if (r.google_place_id) return "place:" + r.google_place_id;
  if (r.instagram_handle) return "ig:" + r.instagram_handle;
  if (r.email && !(r.flags ?? []).includes("email_generic")) return "em:" + r.email;
  for (const p of r.phones ?? []) if (p.e164) return "ph:" + p.e164;
  if (r.email) return "em:" + r.email;
  const base = [slugName(r.full_name ?? ""), slugName(r.company_name ?? ""), r.country_iso2 ?? ""].join("|");
  return "weak:" + digest(base, 10);
}

/** Keys allowed to merge two records. Generic/shared mailboxes are weak and never merge. */
export function strongKeys(r: Lead, flags: string[], generic: Set<string>): string[] {
  const ks: string[] = [];
  if (r.linkedin_slug && r.linkedin_url) ks.push("li:" + r.linkedin_slug);
  if (r.company_linkedin_url && r.lead_type === "business") ks.push("cli:" + String(r.company_linkedin_url).split("/").pop());
  if (r.google_place_id) ks.push("place:" + r.google_place_id);
  if (r.instagram_handle) ks.push("ig:" + r.instagram_handle);
  for (const e of r.emails ?? []) {
    const local = e.split("@")[0];
    if (!generic.has(local) && !flags.includes("email_third_party")) ks.push("em:" + e);
  }
  for (const p of r.phones ?? []) if (p.e164) ks.push("ph:" + p.e164);
  return ks;
}

// ------------------------------------------------------------------ weekly report (activity)
function colValue(hdr: (string | null)[], cells: Cell[], name: string): Cell {
  const i = hdr.findIndex((h, i) => h && h.includes(name) && i < cells.length);
  return i === -1 ? null : cells[i];
}

export async function parseWeeklyReport(cfg: Config, file: string, sheetName: string): Promise<Dict> {
  const sheet = await Sheet.open(file, sheetName);
  const blocks: Dict[] = [];
  const events: Dict[] = [];
  let cur: Dict | null = null;
  let hdr: (string | null)[] | null = null;
  const dummy = () => new Ctx(cfg, {});
  for (const [rn, cells] of sheet.rows) {
    const ne = cells.filter(nz).map((c) => pyStr(c).trim());
    if (!ne.length) continue;
    const line = ne.join(" ");
    if (line.toUpperCase().startsWith("WEEKLY PROGRESS")) {
      cur = { title: line, days: [], declared_totals: null, last_updated: null, row: rn };
      blocks.push(cur);
      hdr = null;
      continue;
    }
    if (line.toLowerCase().startsWith("report last updated")) {
      if (cur) cur.last_updated = line;
      continue;
    }
    if (cur === null) continue;
    if (ne.includes("Date") && ne.some((x) => x.includes("Connection Requests"))) {
      hdr = cells.map((c) => (nz(c) ? nkey(c) : null));
      continue;
    }
    if (hdr === null) continue;
    const get = (name: string) => colValue(hdr!, cells, name);
    const first = nz(cells[0]) ? pyStr(cells[0]).trim() : "";
    if (first.toLowerCase() === "total" || cells.slice(0, 2).some((c) => nz(c) && pyStr(c).trim().toLowerCase() === "total")) {
      const nums = cells.map((c) => (nz(c) && /\d/.test(pyStr(c)) ? t_int(c, dummy(), null) : null)).filter((n) => n !== null);
      cur.declared_totals = { row: rn, numbers_in_order: nums };
      continue;
    }
    const dateRaw = get("date");
    if (!nz(dateRaw)) continue;
    const [iso, notes] = parseDate(dateRaw, cfg);
    const day: Dict = { row: rn, date_raw: pyStr(dateRaw).trim(), date: iso, flags: [] as string[] };
    for (const n of notes) day.flags.push(n.split(":")[0]);
    if (iso && daysAfterAsOf(iso, cfg) > 120) {
      day.flags.push("date_year_suspect");
      const wm = /^\s*([A-Za-z]{3})/.exec(pyStr(dateRaw));
      if (wm && WEEKDAYS.includes(wm[1].toLowerCase())) {
        const [, m0, d0] = iso.split("-").map(Number);
        for (const y of [cfg.asOf.y, cfg.asOf.y - 1, cfg.asOf.y + 1]) {
          const cand = new Date(Date.UTC(2000, m0 - 1, d0));
          cand.setUTCFullYear(y);
          if (cand.getUTCMonth() !== m0 - 1) continue; // 29 Feb in a non-leap year
          if ((cand.getUTCDay() + 6) % 7 === WEEKDAYS.indexOf(wm[1].toLowerCase())) {
            day.date_suggested = cand.toISOString().slice(0, 10);
            break;
          }
        }
      }
    }
    for (const [key, label] of [
      ["totalconnectionrequestssent", "requests_sent"],
      ["acceptedmessagessent", "accepted_or_messages_sent"],
      ["meetingsbooked", "meetings_booked"],
      ["replied", "replied"],
      ["messageleftonseen", "left_on_seen"],
      ["notinterested", "not_interested"],
    ] as const) {
      const raw = get(key);
      if (!nz(raw)) {
        day[label] = null;
        continue;
      }
      const txt = pyStr(raw).trim();
      if (/limit/i.test(txt)) {
        day[label] = null;
        day.limit_hit = true;
        events.push({ row: rn, date: iso, kind: "linkedin_limit_event", text: txt });
        continue;
      }
      if (txt.toLowerCase().includes("verified")) {
        day[label] = null;
        day.flags.push(`${label}_not_verified`);
        continue;
      }
      day[label] = t_int(txt, dummy(), null);
      const m = /\((.*?)\)/.exec(txt);
      if (m) (day.notes ??= {})[label] = m[1];
    }
    let noteName: string | null = null;
    for (let i = 8; i < cells.length; i++) if (nz(cells[i])) { noteName = pyStr(cells[i]).trim(); break; }
    if (noteName) day.meeting_lead_name = noteName;
    cur.days.push(day);
  }
  const names = ["requests_sent", "accepted_or_messages_sent", "meetings_booked", "replied", "not_interested"];
  for (const b of blocks) {
    const comp: Record<string, number> = {};
    for (const d of b.days) for (const k of names) comp[k] = (comp[k] ?? 0) + (d[k] || 0);
    b.computed_totals = comp;
    const dt = b.declared_totals;
    if (dt) {
      const n: number[] = dt.numbers_in_order;
      dt.by_name_guess = n.length === names.length ? Object.fromEntries(names.map((k, i) => [k, n[i]])) : null;
      if (n.length === names.length) {
        const mm: Dict = {};
        names.forEach((k, i) => {
          if (n[i] !== (comp[k] ?? 0)) mm[k] = { declared: n[i], computed: comp[k] ?? 0 };
        });
        b.total_mismatches = mm;
      }
    }
  }
  return { blocks, events };
}
