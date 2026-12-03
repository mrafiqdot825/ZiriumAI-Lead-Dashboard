import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js/max";
import { Ctx } from "./ctx.js";
import { daysAfterAsOf, parseDate } from "./dates.js";
import { isLower, isoDateTime, parseQsl, pyRegex, pyStr, pyTitle, urlencode, urlparse, urlunparse, type Dict } from "./py.js";

export type Transform = (v: any, ctx: Ctx, arg?: string | null) => any;

const EMAIL_RE = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
export const LI_RE = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)*linkedin\.com\/(in|company|school|showcase|sales\/(?:lead|people|company))\/([^/?#\s"')]+)/i;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const stripDots = (s: string) => s.replace(/^\.+|\.+$/g, "");

export const t_text: Transform = (v) => (v instanceof Date ? isoDateTime(v) : v);

export const t_int: Transform = (v) => {
  if (v === null || v === undefined) return null;
  const m = /-?\d[\d,]*/.exec(pyStr(v));
  return m ? parseInt(m[0].replace(/,/g, ""), 10) : null;
};

export const t_float: Transform = (v, ctx) => {
  const s = pyStr(v).replace(/,/g, "").trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return Number(s);
  ctx.flag("number_unparsed");
  return null;
};

export const t_email: Transform = (v, ctx) => {
  const s = pyStr(v);
  const found = s.match(EMAIL_RE);
  if (!found) {
    ctx.flag("email_invalid");
    ctx.set("extra.email_raw_invalid", s);
    return null;
  }
  const R = ctx.cfg.rules.email;
  const out: string[] = [];
  for (const raw of found) {
    const e = stripDots(raw.toLowerCase());
    const at = e.indexOf("@");
    const local = at === -1 ? e : e.slice(0, at);
    const dom = at === -1 ? "" : e.slice(at + 1);
    if (R.placeholder_domains.includes(dom)) {
      ctx.flag("email_placeholder");
      continue;
    }
    if (R.generic_local_parts.includes(local)) ctx.flag("email_generic");
    if (R.third_party_domains.includes(dom)) ctx.flag("email_third_party");
    out.push(e);
  }
  for (const e of out.slice(1)) ctx.add("emails", e);
  if (out.length) ctx.add("emails", out[0]);
  return out.length ? out[0] : null;
};

function parsePhoneLib(value: string, region: string | undefined) {
  try {
    const n = parsePhoneNumberFromString(value, region as CountryCode | undefined);
    return n && n.isValid() ? n : null;
  } catch {
    return null;
  }
}

function parsePhonePart(part: string, region: string | undefined, ctx: Ctx, isWa: boolean): Dict {
  const raw = part.trim();
  let label: string | null = null;
  let rawCore = raw;
  const m = /\(([A-Za-z ]+)\)\s*$/.exec(raw);
  if (m && ctx.cfg.rules.phones.label_words.includes(m[1].trim().toLowerCase())) {
    label = m[1].trim().toLowerCase();
    rawCore = raw.slice(0, m.index).trim();
  }
  for (const p of ctx.cfg.rules.phones.prefixes_to_strip as string[]) {
    rawCore = rawCore.replace(new RegExp(`^${p}\\s*[:\\-]?\\s*`, "i"), "");
  }
  let digits = rawCore.replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = "+" + digits.slice(2);
  digits = digits ? digits[0] + digits.slice(1).replace(/\+/g, "") : digits;
  const entry: Dict = { e164: null, raw, label, region: null, is_whatsapp: isWa, normalization: "unresolved" };
  if (!digits || digits.replace(/\D/g, "").length < 6) {
    ctx.flag("phone_invalid");
    return entry;
  }
  const tries: [string | undefined, string, string][] = [];
  if (digits.startsWith("+")) tries.push([undefined, "as_given", digits]);
  else {
    if (region) tries.push([region, "national_with_region", digits]);
    if (digits.replace(/\D/g, "").length >= 10) tries.push([undefined, "assumed_plus_prefix", "+" + digits]);
  }
  for (const [reg, how, val] of tries) {
    const n = parsePhoneLib(val, reg);
    if (n) {
      entry.e164 = n.number;
      entry.region = n.country ?? "001";
      entry.normalization = how;
      if (how === "assumed_plus_prefix") ctx.flag("phone_assumed_plus_prefix");
      return entry;
    }
  }
  entry.national_digits = digits.replace(/\D/g, "");
  ctx.flag(!region && !digits.startsWith("+") ? "phone_country_unknown" : "phone_invalid");
  return entry;
}

export const t_phone: Transform = (v, ctx, arg) => {
  const parts = pyStr(v)
    .split(/\s*[;|]\s*|\s+\/\s+/)
    .filter((p) => p.trim());
  const region = ctx.country;
  for (const p of parts) {
    const entry = parsePhonePart(p, region, ctx, arg === "whatsapp");
    const key = entry.e164 || entry.raw;
    const phones: Dict[] = ctx.rec.phones ?? [];
    if (!phones.some((x) => (x.e164 || x.raw) === key)) {
      if (!ctx.rec.phones) ctx.rec.phones = phones;
      phones.push(entry);
    } else if (arg === "whatsapp") {
      for (const x of phones) if ((x.e164 || x.raw) === key) x.is_whatsapp = true;
    }
  }
  return null; // phones are stored directly
};

function li(v: unknown, ctx: Ctx, want: "person" | "company"): string | null {
  const s = pyStr(v);
  const m = LI_RE.exec(s);
  if (!m) {
    ctx.flag("linkedin_not_a_url");
    ctx.set(/linkedin/i.test(s) ? "extra.linkedin_label" : "extra.linkedin_raw", s);
    return null;
  }
  const kind = m[1].toLowerCase();
  const slug = m[2].toLowerCase().replace(/\.+$/, "");
  if (kind.startsWith("sales/")) {
    ctx.flag("linkedin_sales_navigator_url");
    return null;
  }
  const url = `https://www.linkedin.com/${kind}/${slug}`;
  const isPerson = kind === "in";
  if ((want === "person") !== isPerson) {
    ctx.flag("linkedin_url_in_wrong_column");
    ctx.set(isPerson ? "linkedin_url" : "company_linkedin_url", url);
    if (isPerson) ctx.set("linkedin_slug", slug);
    return null;
  }
  if (isPerson) ctx.set("linkedin_slug", slug);
  return url;
}
export const t_linkedin_url: Transform = (v, ctx) => li(v, ctx, "person");
export const t_linkedin_company_url: Transform = (v, ctx) => li(v, ctx, "company");

function host(url: string): string {
  const netloc = urlparse(url.includes("//") ? url : "//" + url).netloc.toLowerCase();
  const h = netloc.split("@").pop()!.split(":")[0];
  return h.startsWith("www.") ? h.slice(4) : h;
}

function cleanUrl(u0: string, ctx: Ctx): string {
  let u = u0.trim().replace(/[.,;)]+$/, "");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = "https://" + u;
  const p = urlparse(u);
  const drop = new Set<string>(ctx.cfg.rules.websites.tracking_params);
  const q = parseQsl(p.query).filter(([k]) => !drop.has(k));
  const path = p.path !== "" && p.path !== "/" ? p.path.replace(/\/+$/, "") : "";
  return urlunparse(p.scheme.toLowerCase(), p.netloc.toLowerCase(), path, urlencode(q));
}

export const t_url: Transform = (v, ctx) => {
  const s = pyStr(v).trim();
  if (!/[A-Za-z0-9-]+\.[A-Za-z]{2,}/.test(s)) {
    ctx.flag("website_not_a_url");
    ctx.set("extra.website_raw", s);
    return null;
  }
  const h = host(s);
  const W = ctx.cfg.rules.websites;
  for (const [sh, route] of Object.entries(W.social_hosts as Dict)) {
    if (h === sh || h.endsWith("." + sh)) {
      const url = cleanUrl(s, ctx);
      if (route === "linkedin") {
        const m = LI_RE.exec(url);
        if (m) {
          const kind = m[1].toLowerCase();
          ctx.set(kind === "in" ? "linkedin_url" : "company_linkedin_url", `https://www.linkedin.com/${kind}/${m[2].toLowerCase()}`);
        }
        ctx.flag("website_is_social_page");
        return null;
      }
      if (route === "instagram_url") {
        const hm = /^https?:\/\/[^/]+\/([^/?#]+)/.exec(url);
        if (hm && !["p", "reel", "explore", "accounts"].includes(hm[1].toLowerCase()))
          ctx.set("instagram_handle", hm[1].replace(/^@+/, "").toLowerCase());
      }
      ctx.set(route as string, url);
      ctx.flag("website_is_social_page");
      return null;
    }
  }
  for (const th of W.third_party_hosts as string[]) {
    if (h === th || h.endsWith("." + th)) {
      ctx.set("extra.third_party_page", cleanUrl(s, ctx));
      ctx.flag("website_is_third_party_page");
      return null;
    }
  }
  const url = cleanUrl(s, ctx);
  ctx.set("website_domain", host(url));
  return url;
};

export const t_instagram: Transform = (v) => {
  let h = pyStr(v).trim().replace(/^@+/, "").toLowerCase();
  const m = /instagram\.com\/([^/?#]+)/.exec(h);
  if (m) h = m[1];
  return h || null;
};

export const t_google_maps: Transform = (v, ctx) => {
  const s = pyStr(v);
  const m = /19s(ChIJ[\w-]+)/.exec(s);
  if (m) ctx.set("google_place_id", m[1]);
  const base = s.split("?")[0];
  if (!base.includes("google.") && !base.includes("goo.gl") && !base.includes("maps.app")) {
    ctx.flag("google_maps_not_a_url");
    ctx.set("extra.google_maps_label", s);
    return null;
  }
  return base;
};

const splitTokens = (raw: string) => raw.split(/[,/;|]/).map((t) => t.trim()).filter(Boolean);
export const t_country: Transform = (v, ctx) => {
  const C = ctx.cfg.country;
  const raw = pyStr(v).trim();
  ctx.set("country_raw", raw);
  const nk = new Set((C.not_a_country as string[]).map((x) => nkeyLocal(x)));
  if (nk.has(nkeyLocal(raw))) {
    ctx.flag("country_not_specific");
    return null;
  }
  const toks = splitTokens(raw);
  let found: string | null = null;
  for (const t of [...toks].reverse()) {
    const k = nkeyLocal(t);
    if (k in C.aliases) {
      found = C.aliases[k];
      break;
    }
    if (k in C.us_states) {
      ctx.set("region_state", C.us_states[k]);
      found = "US";
      break;
    }
  }
  for (const t of toks) {
    const k = t.toLowerCase();
    if (k in C.city_hints) {
      ctx.set("city", isLower(t) ? pyTitle(t) : t);
      if (!found) found = C.city_hints[k];
    }
  }
  if (!found) {
    ctx.flag("country_unresolved");
    ctx.unresolved.push(["country", raw]);
    return null;
  }
  return found;
};
import { nkey as nkeyLocal } from "./py.js";

export const t_city_area: Transform = (v, ctx) => {
  const s = pyStr(v);
  const m = /^(.*?)\s*\((.*?)\)\s*$/.exec(s);
  if (m) {
    ctx.set("area", m[2].trim());
    return m[1].trim();
  }
  return s;
};

export const t_date: Transform = (v, ctx) => {
  const [iso, notes] = parseDate(v, ctx.cfg, ctx.cfg.rules.dates.dayfirst);
  if (iso === null) {
    ctx.flag("date_unparsed");
    ctx.set("extra.date_raw_unparsed", pyStr(v));
    return null;
  }
  for (const n of notes) ctx.flag(n.split(":")[0]);
  if (daysAfterAsOf(iso, ctx.cfg) > 120) ctx.flag("date_in_future_suspect");
  return iso;
};

export const t_date_or_note: Transform = (v, ctx) => {
  const [iso] = parseDate(v, ctx.cfg, ctx.cfg.rules.dates.dayfirst);
  if (iso === null) {
    ctx.set("notes", pyStr(v));
    ctx.flag("date_column_contains_text");
    return null;
  }
  return iso;
};

export const t_status: Transform = (v, ctx, arg) => {
  const ch = arg || "other";
  const key = nkeyLocal(v);
  const S = ctx.cfg.status;
  const hit = S.channel_overrides?.[ch]?.[key] || S.aliases[key];
  ctx.set(`channels.${ch}.status_raw`, pyStr(v));
  if (!hit) {
    ctx.flag("status_unmapped");
    ctx.unresolved.push([`status:${ch}`, pyStr(v)]);
    return null;
  }
  for (const f of hit.flags ?? []) ctx.flag(f);
  ctx.set(`channels.${ch}.status_confidence`, hit.confidence);
  return hit.id;
};

export const t_name_role: Transform = (v, ctx) => {
  const s = pyStr(v);
  const m = /\s+[-–—]\s*|\s*[–—]\s+/.exec(s);
  if (m) {
    const [a, b] = [s.slice(0, m.index), s.slice(m.index + m[0].length)];
    if (b.trim()) {
      ctx.set("job_title", b.trim());
      ctx.flag("name_role_split");
      return a.trim();
    }
  }
  return s;
};

export const t_fit_tier: Transform = (v, ctx) => {
  ctx.set("fit_tier_label", pyStr(v));
  const m = /^\s*([A-Da-d])\b/.exec(pyStr(v));
  return m ? m[1].toUpperCase() : pyStr(v);
};

export const t_strength: Transform = (v, ctx) => {
  const m = /^([\p{L}\p{N}_]+)\s*(?:\((.*)\))?/u.exec(pyStr(v));
  if (m && m[2]) ctx.set("extra.lead_strength_note", m[2]);
  return m ? m[1] : pyStr(v);
};

export const t_yes_partial: Transform = (v) => {
  const s = pyStr(v).toLowerCase();
  return s.startsWith("yes") ? "yes" : s.startsWith("partly") ? "partial" : "no";
};

export const t_route_linkedin: Transform = (v, ctx) => {
  if (LI_RE.test(pyStr(v))) {
    const url = li(v, ctx, "person");
    if (url) ctx.set("linkedin_url", url);
    return null;
  }
  return pyStr(v);
};

export const t_route_account_note: Transform = (v, ctx) => {
  const m = /^([A-Za-z]+) Profile$/.exec(pyStr(v).trim());
  if (m) {
    ctx.set("linkedin_account", m[1], true);
    return null;
  }
  return pyStr(v);
};

export const t_route_has_website: Transform = (v, ctx) => {
  const s = pyStr(v);
  const m = /^Has website:?\s*(\S+)?\s*$/i.exec(s);
  if (m) {
    ctx.add("tags", "has_website");
    if (m[1]) {
      const u = t_url(m[1], ctx);
      if (u) ctx.set("website", u);
    }
    return null;
  }
  return s;
};

export const t_semicolon_list: Transform = (v, ctx) => {
  for (const x of pyStr(v).split(/\s*;\s*/)) if (x) ctx.add("tags", x.trim());
  return null;
};

export const t_split_email: Transform = (v, ctx) => {
  const s = pyStr(v);
  const found = s.match(EMAIL_RE);
  if (!found) return s;
  t_email(found[0], ctx);
  if ((ctx.rec.emails ?? []).includes(found[0].toLowerCase()) && !ctx.rec.email) ctx.rec.email = found[0].toLowerCase();
  ctx.flag("email_found_in_phone_column");
  const rest = s.replace(new RegExp("[|;,]?\\s*" + escapeRe(found[0]), "g"), "").replace(/^[ |;,]+|[ |;,]+$/g, "");
  return rest || null;
};

export const t_lower: Transform = (v) => pyStr(v).toLowerCase();

export const TRANSFORMS: Record<string, Transform> = {
  text: t_text, int: t_int, float: t_float, email: t_email, phone: t_phone,
  linkedin_url: t_linkedin_url, linkedin_company_url: t_linkedin_company_url, url: t_url,
  instagram: t_instagram, google_maps: t_google_maps, country: t_country, city_area: t_city_area,
  date: t_date, date_or_note: t_date_or_note, status: t_status, name_role: t_name_role,
  fit_tier: t_fit_tier, strength: t_strength, yes_partial: t_yes_partial,
  route_linkedin: t_route_linkedin, route_account_note: t_route_account_note,
  route_has_website: t_route_has_website, semicolon_list: t_semicolon_list,
  split_email: t_split_email, lower: t_lower,
};
void pyRegex;
