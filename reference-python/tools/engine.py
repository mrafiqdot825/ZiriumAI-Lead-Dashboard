#!/usr/bin/env python3
"""Rule-based import engine (no AI). Reads a source file + a mapping JSON -> normalized leads.

Design rules (from research in json-mapping/config/research_sources.json):
  * nothing is dropped silently: every source column is mapped, ignored-with-reason, or reported as unmapped
  * unknown status/country values are never guessed -> data/reports/unresolved_values.json
  * strong identity keys only (LinkedIn slug, Google place id, Instagram handle, non-generic email, E.164 phone)
"""

import calendar
import csv
import datetime as dt
import difflib
import functools
import hashlib
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import openpyxl
import phonenumbers
from jsonio import read_json
from openpyxl.utils import get_column_letter

AS_OF = dt.date(2026, 11, 30)  # "today" for sanity checks (set by build)


def nkey(s):
    s = unicodedata.normalize("NFKC", str(s)).lower()
    return re.sub(r"[\W_]+", "", s)


class Config:
    def __init__(self, root):
        root = Path(root)
        self.root = root
        self.status = read_json(root / "json-mapping/config/status_map.json")
        self.country = read_json(root / "json-mapping/config/country_map.json")
        self.rules = read_json(root / "json-mapping/config/value_rules.json")
        self.aliases = read_json(root / "json-mapping/config/field_aliases.json")
        self.generic_local_parts = frozenset(self.rules["email"]["generic_local_parts"])
        self.status_order = {s["id"]: s["order"] for s in self.status["canonical"]}
        self.status_kind = {s["id"]: s["kind"] for s in self.status["canonical"]}
        self.null_tokens = set(self.rules["null_tokens"])


# ------------------------------------------------------------------ record context
class Ctx:
    def __init__(self, cfg, mapping):
        self.cfg, self.mapping = cfg, mapping
        self.rec = {}
        self.flags = []
        self.unresolved = []  # (kind, raw)

    def flag(self, f):
        if f not in self.flags:
            self.flags.append(f)

    def get(self, path, default=None):
        d = self.rec
        for p in path.split("."):
            if not isinstance(d, dict) or p not in d:
                return default
            d = d[p]
        return d

    def set(self, path, value, overwrite=False):
        if value is None or value == "":
            return
        d = self.rec
        parts = path.split(".")
        for p in parts[:-1]:
            d = d.setdefault(p, {})
        cur = d.get(parts[-1])
        if cur is not None and not overwrite:
            if cur != value:
                self.flag(f"conflict_in_row:{path}")
            return
        d[parts[-1]] = value

    def add(self, path, value):
        if value is None or value == "":
            return
        d = self.rec
        parts = path.split(".")
        for p in parts[:-1]:
            d = d.setdefault(p, {})
        lst = d.setdefault(parts[-1], [])
        if value not in lst:
            lst.append(value)

    @property
    def country(self):
        return self.rec.get("country_iso2") or self.mapping.get("defaults", {}).get("fields", {}).get("country_iso2")


# ------------------------------------------------------------------ basic cleaners
def clean_text(v, cfg):
    if v is None:
        return None
    if isinstance(v, (dt.datetime, dt.date)):
        return v
    if isinstance(v, bool):
        return v
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    s = str(v).replace(" ", " ").replace("​", "").strip()
    s = re.sub(r"[ \t\r\n]+", " ", s)
    if s.lower() in cfg.null_tokens:
        return None
    return s


MONTHS = {m.lower(): i for i, m in enumerate(calendar.month_name) if m}
MONTHS.update({m.lower(): i for i, m in enumerate(calendar.month_abbr) if m})
MONTHS["sept"] = 9
WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]


def fix_month(tok, cutoff=0.75):
    t = tok.lower().strip(".,")
    if t in MONTHS:
        return MONTHS[t]
    m = difflib.get_close_matches(t, [k for k in MONTHS if len(k) > 3], n=1, cutoff=cutoff)
    return MONTHS[m[0]] if m else None


def parse_date(v, cfg, dayfirst=True):
    """-> (iso_date|None, notes[])"""
    notes = []
    if v is None:
        return None, notes
    if isinstance(v, dt.datetime):
        return v.date().isoformat(), notes
    if isinstance(v, dt.date):
        return v.isoformat(), notes
    s = str(v).strip()
    s = re.sub(r"\(.*?\)", " ", s)
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        try:
            return dt.date(int(m[1]), int(m[2]), int(m[3])).isoformat(), notes
        except ValueError:
            return None, notes
    m = re.fullmatch(r"\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*", s)
    if m:
        a, b, y = int(m[1]), int(m[2]), int(m[3])
        d, mo = (a, b) if dayfirst else (b, a)
        try:
            return dt.date(y, mo, d).isoformat(), notes
        except ValueError:
            return None, notes
    wd = None
    toks = re.findall(r"[A-Za-z]+|\d+", re.sub(r"(\d+)(st|nd|rd|th)\b", r"\1", s, flags=re.I))
    day = month = year = None
    for t in toks:
        tl = t.lower()
        if t.isdigit():
            if len(t) == 4:
                year = int(t)
            elif day is None and 1 <= int(t) <= 31:
                day = int(t)
        elif tl in MONTHS:  # exact month name / abbreviation
            month = month or MONTHS[tl]
        elif len(tl) >= 3 and tl[:3] in WEEKDAYS:  # monday, mon, thurs, thur ...
            wd = WEEKDAYS.index(tl[:3])
        elif len(tl) >= 4:  # typo such as "Sepetember"
            mo = fix_month(tl, cfg.rules["dates"]["month_typo_cutoff"])
            if mo and month is None:
                month = mo
                notes.append(f"month_typo_repaired:{t}")
    if day and month and year:
        try:
            d = dt.date(year, month, day)
        except ValueError:
            return None, notes
        if wd is not None and d.weekday() != wd:
            notes.append(f"weekday_mismatch:{WEEKDAYS[wd]}!={WEEKDAYS[d.weekday()]}")
        return d.isoformat(), notes
    return None, notes


# ------------------------------------------------------------------ transforms
def t_text(v, ctx, arg=None):
    return v if not isinstance(v, (dt.datetime, dt.date)) else v.isoformat()


def t_int(v, ctx, arg=None):
    if v is None:
        return None
    m = re.search(r"-?\d[\d,]*", str(v))
    return int(m.group(0).replace(",", "")) if m else None


def t_float(v, ctx, arg=None):
    try:
        return float(str(v).replace(",", ""))
    except ValueError:
        ctx.flag("number_unparsed")
        return None


def t_email(v, ctx, arg=None):
    s = str(v)
    found = re.findall(r"[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", s)
    if not found:
        ctx.flag("email_invalid")
        ctx.set("extra.email_raw_invalid", s)
        return None
    R = ctx.cfg.rules["email"]
    out = []
    for e in found:
        e = e.lower().strip(".")
        local, _, dom = e.partition("@")
        if dom in R["placeholder_domains"]:
            ctx.flag("email_placeholder")
            continue
        if local in R["generic_local_parts"]:
            ctx.flag("email_generic")
        if dom in R["third_party_domains"]:
            ctx.flag("email_third_party")
        out.append(e)
    for e in out[1:]:
        ctx.add("emails", e)
    if out:
        ctx.add("emails", out[0])
    return out[0] if out else None


def _parse_phone_part(part, region, ctx, is_wa):
    raw = part.strip()
    label = None
    m = re.search(r"\(([A-Za-z ]+)\)\s*$", raw)
    if m and m.group(1).strip().lower() in ctx.cfg.rules["phones"]["label_words"]:
        label = m.group(1).strip().lower()
        raw_core = raw[: m.start()].strip()
    else:
        raw_core = raw
    for p in ctx.cfg.rules["phones"]["prefixes_to_strip"]:
        raw_core = re.sub(rf"^{p}\s*[:\-]?\s*", "", raw_core, flags=re.I)
    digits = re.sub(r"[^\d+]", "", raw_core)
    if digits.startswith("00"):
        digits = "+" + digits[2:]
    digits = digits[0] + digits[1:].replace("+", "") if digits else digits
    entry = {
        "e164": None,
        "raw": raw,
        "label": label,
        "region": None,
        "is_whatsapp": is_wa,
        "normalization": "unresolved",
    }
    if not digits or len(re.sub(r"\D", "", digits)) < 6:
        ctx.flag("phone_invalid")
        return entry

    def ok(n):
        return phonenumbers.is_valid_number(n)

    try_list = []
    if digits.startswith("+"):
        try_list.append((None, "as_given", digits))
    else:
        if region:
            try_list.append((region, "national_with_region", digits))
        if len(re.sub(r"\D", "", digits)) >= 10:
            try_list.append((None, "assumed_plus_prefix", "+" + digits))
    for reg, how, val in try_list:
        try:
            n = phonenumbers.parse(val, reg)
        except phonenumbers.NumberParseException:
            continue
        if ok(n):
            entry.update(
                e164=phonenumbers.format_number(n, phonenumbers.PhoneNumberFormat.E164),
                region=phonenumbers.region_code_for_number(n),
                normalization=how,
            )
            if how == "assumed_plus_prefix":
                ctx.flag("phone_assumed_plus_prefix")
            return entry
    entry["national_digits"] = re.sub(r"\D", "", digits)
    ctx.flag("phone_country_unknown" if not region and not digits.startswith("+") else "phone_invalid")
    return entry


def t_phone(v, ctx, arg=None):
    s = str(v)
    parts = [p for p in re.split(r"\s*[;|]\s*|\s+/\s+", s) if p.strip()]
    region = ctx.country
    for p in parts:
        entry = _parse_phone_part(p, region, ctx, arg == "whatsapp")
        key = entry["e164"] or entry["raw"]
        if not any((x["e164"] or x["raw"]) == key for x in ctx.rec.get("phones", [])):
            ctx.rec.setdefault("phones", []).append(entry)
        else:
            for x in ctx.rec["phones"]:
                if (x["e164"] or x["raw"]) == key and arg == "whatsapp":
                    x["is_whatsapp"] = True
    return None  # phones are stored directly


LI_RE = re.compile(
    r"(?:https?://)?(?:[a-z0-9-]+\.)*linkedin\.com/(in|company|school|showcase|sales/(?:lead|people|company))/([^/?#\s\"')]+)",
    re.I,
)


def _li(v, ctx, want):
    m = LI_RE.search(str(v))
    if not m:
        if re.search(r"linkedin", str(v), re.I):
            ctx.flag("linkedin_not_a_url")
            ctx.set("extra.linkedin_label", str(v))
        else:
            ctx.flag("linkedin_not_a_url")
            ctx.set("extra.linkedin_raw", str(v))
        return None
    kind, slug = m.group(1).lower(), m.group(2).lower().rstrip(".")
    if kind.startswith("sales/"):
        ctx.flag("linkedin_sales_navigator_url")  # R19: not accepted as canonical
        return None
    url = f"https://www.linkedin.com/{kind}/{slug}"
    is_person = kind == "in"
    if (want == "person") != is_person:
        ctx.flag("linkedin_url_in_wrong_column")
        ctx.set("linkedin_url" if is_person else "company_linkedin_url", url)
        if is_person:
            ctx.set("linkedin_slug", slug)
        return None
    if is_person:
        ctx.set("linkedin_slug", slug)
    return url


def t_linkedin_url(v, ctx, arg=None):
    return _li(v, ctx, "person")


def t_linkedin_company_url(v, ctx, arg=None):
    return _li(v, ctx, "company")


def _host(url):
    h = urlparse(url if "//" in url else "//" + url).netloc.lower().split("@")[-1].split(":")[0]
    return h[4:] if h.startswith("www.") else h


def _clean_url(u, cfg):
    u = u.strip().rstrip(".,;)")
    if not re.match(r"^[a-z][a-z0-9+.-]*://", u, re.I):
        u = "https://" + u
    p = urlparse(u)
    drop = set(cfg.rules["websites"]["tracking_params"])
    q = [(k, v) for k, v in parse_qsl(p.query, keep_blank_values=True) if k not in drop]
    path = p.path.rstrip("/") if p.path not in ("", "/") else ""
    return urlunparse((p.scheme.lower(), p.netloc.lower(), path, "", urlencode(q), ""))


def t_url(v, ctx, arg=None):
    s = str(v).strip()
    if not re.search(r"[A-Za-z0-9-]+\.[A-Za-z]{2,}", s):
        ctx.flag("website_not_a_url")
        ctx.set("extra.website_raw", s)
        return None
    host = _host(s)
    W = ctx.cfg.rules["websites"]
    for h, route in W["social_hosts"].items():
        if host == h or host.endswith("." + h):
            url = _clean_url(s, ctx.cfg)
            if route == "linkedin":
                m = LI_RE.search(url)
                if m:
                    kind = m.group(1).lower()
                    ctx.set(
                        "linkedin_url" if kind == "in" else "company_linkedin_url",
                        f"https://www.linkedin.com/{kind}/{m.group(2).lower()}",
                    )
                ctx.flag("website_is_social_page")
                return None
            if route == "instagram_url":
                hm = re.match(r"https?://[^/]+/([^/?#]+)", url)
                if hm and hm.group(1).lower() not in ("p", "reel", "explore", "accounts"):
                    ctx.set("instagram_handle", hm.group(1).lstrip("@").lower())
            ctx.set(route, url)
            ctx.flag("website_is_social_page")
            return None
    for h in W["third_party_hosts"]:
        if host == h or host.endswith("." + h):
            ctx.set("extra.third_party_page", _clean_url(s, ctx.cfg))
            ctx.flag("website_is_third_party_page")
            return None
    url = _clean_url(s, ctx.cfg)
    ctx.set("website_domain", _host(url))
    return url


def t_instagram(v, ctx, arg=None):
    h = str(v).strip().lstrip("@").lower()
    m = re.search(r"instagram\.com/([^/?#]+)", h)
    if m:
        h = m.group(1)
    return h or None


def t_google_maps(v, ctx, arg=None):
    s = str(v)
    m = re.search(r"19s(ChIJ[\w-]+)", s)
    if m:
        ctx.set("google_place_id", m.group(1))
    base = s.split("?")[0]
    if "google." not in base and "goo.gl" not in base and "maps.app" not in base:
        ctx.flag("google_maps_not_a_url")
        ctx.set("extra.google_maps_label", s)
        return None
    return base


def t_country(v, ctx, arg=None):
    C = ctx.cfg.country
    raw = str(v).strip()
    ctx.set("country_raw", raw)
    if nkey(raw) in {nkey(x) for x in C["not_a_country"]}:
        ctx.flag("country_not_specific")
        return None
    toks = [t.strip() for t in re.split(r"[,/;|]", raw) if t.strip()]
    found_iso = None
    for t in reversed(toks):
        k = nkey(t)
        if k in C["aliases"]:
            found_iso = C["aliases"][k]
            break
        if k in C["us_states"]:
            ctx.set("region_state", C["us_states"][k])
            found_iso = "US"
            break
    for t in toks:
        k = t.lower()
        if k in C["city_hints"]:
            ctx.set("city", t.title() if t.islower() else t)
            if not found_iso:
                found_iso = C["city_hints"][k]
    if not found_iso:
        ctx.flag("country_unresolved")
        ctx.unresolved.append(("country", raw))
        return None
    return found_iso


def t_city_area(v, ctx, arg=None):
    m = re.match(r"^(.*?)\s*\((.*?)\)\s*$", str(v))
    if m:
        ctx.set("area", m.group(2).strip())
        return m.group(1).strip()
    return str(v)


def t_date(v, ctx, arg=None):
    iso, notes = parse_date(v, ctx.cfg, ctx.cfg.rules["dates"]["dayfirst"])
    if iso is None:
        ctx.flag("date_unparsed")
        ctx.set("extra.date_raw_unparsed", str(v))
        return None
    for n in notes:
        ctx.flag(n.split(":")[0])
    d = dt.date.fromisoformat(iso)
    if d > AS_OF + dt.timedelta(days=120):
        ctx.flag("date_in_future_suspect")
    return iso


def t_date_or_note(v, ctx, arg=None):
    iso, _notes = parse_date(v, ctx.cfg, ctx.cfg.rules["dates"]["dayfirst"])
    if iso is None:
        ctx.set("notes", str(v))
        ctx.flag("date_column_contains_text")
        return None
    return iso


def t_status(v, ctx, arg=None):
    ch = arg or "other"
    key = nkey(v)
    S = ctx.cfg.status
    hit = S["channel_overrides"].get(ch, {}).get(key) or S["aliases"].get(key)
    ctx.set(f"channels.{ch}.status_raw", str(v))
    if not hit:
        ctx.flag("status_unmapped")
        ctx.unresolved.append((f"status:{ch}", str(v)))
        return None
    for f in hit.get("flags", []):
        ctx.flag(f)
    ctx.set(f"channels.{ch}.status_confidence", hit["confidence"])
    return hit["id"]


def t_name_role(v, ctx, arg=None):
    parts = re.split(r"\s+[-–—]\s*|\s*[–—]\s+", str(v), maxsplit=1)
    if len(parts) == 2 and parts[1].strip():
        ctx.set("job_title", parts[1].strip())
        ctx.flag("name_role_split")
        return parts[0].strip()
    return str(v)


def t_fit_tier(v, ctx, arg=None):
    ctx.set("fit_tier_label", str(v))
    m = re.match(r"^\s*([A-Da-d])\b", str(v))
    return m.group(1).upper() if m else str(v)


def t_strength(v, ctx, arg=None):
    m = re.match(r"^(\w+)\s*(?:\((.*)\))?", str(v))
    if m and m.group(2):
        ctx.set("extra.lead_strength_note", m.group(2))
    return m.group(1) if m else str(v)


def t_yes_partial(v, ctx, arg=None):
    s = str(v).lower()
    return "yes" if s.startswith("yes") else "partial" if s.startswith("partly") else "no"


def t_route_linkedin(v, ctx, arg=None):
    if LI_RE.search(str(v)):
        url = _li(v, ctx, "person")
        if url:
            ctx.set("linkedin_url", url)
        return None
    return str(v)


def t_route_account_note(v, ctx, arg=None):
    m = re.fullmatch(r"([A-Za-z]+) Profile", str(v).strip())
    if m:
        ctx.set("linkedin_account", m.group(1), overwrite=True)
        return None
    return str(v)


def t_route_has_website(v, ctx, arg=None):
    s = str(v)
    m = re.match(r"^Has website:?\s*(\S+)?\s*$", s, re.I)
    if m:
        ctx.add("tags", "has_website")
        if m.group(1):
            u = t_url(m.group(1), ctx)
            if u:
                ctx.set("website", u)
        return None
    return s


def t_semicolon_list(v, ctx, arg=None):
    for x in re.split(r"\s*;\s*", str(v)):
        if x:
            ctx.add("tags", x.strip())
    return None


def t_split_email(v, ctx, arg=None):
    """Cell holds a phone AND an email (e.g. '966 50 057 5802 |info@x.com'): store the email, return the rest for the phone transform."""
    s = str(v)
    found = re.findall(r"[A-Za-z0-9._%+'-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", s)
    if not found:
        return s
    t_email(found[0], ctx)
    if found[0].lower() in ctx.rec.get("emails", []) and not ctx.rec.get("email"):
        ctx.rec["email"] = found[0].lower()
    ctx.flag("email_found_in_phone_column")
    rest = re.sub(r"[|;,]?\s*" + re.escape(found[0]), "", s).strip(" |;,")
    return rest or None


def t_lower(v, ctx, arg=None):
    return str(v).lower()


TRANSFORMS = {
    "text": t_text,
    "int": t_int,
    "float": t_float,
    "email": t_email,
    "phone": t_phone,
    "linkedin_url": t_linkedin_url,
    "linkedin_company_url": t_linkedin_company_url,
    "url": t_url,
    "instagram": t_instagram,
    "google_maps": t_google_maps,
    "country": t_country,
    "city_area": t_city_area,
    "date": t_date,
    "date_or_note": t_date_or_note,
    "status": t_status,
    "name_role": t_name_role,
    "fit_tier": t_fit_tier,
    "strength": t_strength,
    "yes_partial": t_yes_partial,
    "route_linkedin": t_route_linkedin,
    "route_account_note": t_route_account_note,
    "route_has_website": t_route_has_website,
    "semicolon_list": t_semicolon_list,
    "split_email": t_split_email,
    "lower": t_lower,
}


# ------------------------------------------------------------------ loading
def find_sheet(wb, name):
    if name in wb.sheetnames:
        return wb[name]
    for s in wb.sheetnames:
        if s.strip().lower() == str(name).strip().lower():
            return wb[s]
    raise KeyError(f"sheet {name!r} not found in {wb.sheetnames}")


class Sheet:
    """Uniform view of an xlsx sheet or csv: rows[(row_number, [cells])], hyperlinks{(row,col):url}"""

    def __init__(self, path, sheet_name=None, need_hyperlinks=False):
        self.path = Path(path)
        self.hyperlinks = {}
        self.rows = []
        if self.path.suffix.lower() == ".csv":
            with self.path.open(encoding="utf-8-sig", newline="") as f:
                for i, r in enumerate(csv.reader(f), 1):
                    self.rows.append((i, r))
            self.title = None
        else:
            wb = openpyxl.load_workbook(self.path, data_only=True)
            ws = find_sheet(wb, sheet_name)
            self.title = ws.title
            for i, r in enumerate(ws.iter_rows(values_only=True), 1):
                self.rows.append((i, list(r)))
            if need_hyperlinks:
                wbf = openpyxl.load_workbook(self.path)
                wsf = find_sheet(wbf, sheet_name)
                for row in wsf.iter_rows():
                    for c in row:
                        if c.hyperlink and c.hyperlink.target:
                            self.hyperlinks[(c.row, c.column)] = c.hyperlink.target


def nz(v):
    return v is not None and str(v).replace(" ", " ").strip() != ""


# ------------------------------------------------------------------ main mapping run
def get_header_map(mapping, sheet):
    """-> (headers list aligned to columns, header_row_number or None)"""
    lay = mapping["layout"]
    maxc = max((len(r) for _, r in sheet.rows), default=0)
    if lay["headerless"]:
        return [f"col:{get_column_letter(i + 1)}" for i in range(maxc)], None
    hr = lay["header_row"]
    cells = dict(sheet.rows)[hr]
    renames = {nkey(k): v for k, v in mapping.get("header_renames", {}).items()}
    out = []
    for i in range(maxc):
        c = cells[i] if i < len(cells) else None
        h = str(c).strip() if nz(c) else None
        if h is not None and nkey(h) in renames:
            h = renames[nkey(h)]
        out.append(h if h else f"col:{get_column_letter(i + 1)}")
    return out, hr


def fingerprint_score(mapping, sheet):
    fp = [nkey(x) for x in mapping["match"]["header_fingerprint"]]
    if not fp:
        return 0.0
    try:
        headers, _ = get_header_map(mapping, sheet)
    except (KeyError, IndexError):  # header row missing in this sheet -> it cannot match this mapping
        return 0.0
    hs = {nkey(h) for h in headers}
    return sum(1 for x in fp if x in hs) / len(fp)


def row_rule_hits(rule, cells_by_hdr):
    c = rule["if"]

    def g(h):
        return cells_by_hdr.get(nkey(h))

    if "all_blank" in c and not all(not nz(g(h)) for h in c["all_blank"]):
        return False
    if "any_blank" in c and not any(not nz(g(h)) for h in c["any_blank"]):
        return False
    for h, pre in c.get("starts_with", {}).items():
        if not (nz(g(h)) and str(g(h)).strip().lower().startswith(pre.lower())):
            return False
    return all(nz(g(h)) and re.search(rx, str(g(h))) for h, rx in c.get("matches", {}).items())


def run_mapping(cfg, mapping, path, sheet_name=None):
    """Returns dict(leads, report). Works for kind == 'leads'."""
    need_h = any(c.get("use_hyperlink") for c in mapping["columns"])
    sheet = Sheet(path, sheet_name if sheet_name is not None else mapping["match"]["sheet_name"], need_h)
    headers, hr = get_header_map(mapping, sheet)
    lay = mapping["layout"]
    sm = lay.get("section_markers") or {"enabled": False}
    first_data = lay.get("first_data_row") or ((hr + 1) if hr else 1)
    col_index = {nkey(h): i for i, h in enumerate(headers)}
    spec_by_h = {}
    for c in mapping["columns"]:
        spec_by_h[nkey(c["source"])] = c
    ign = {nkey(c["source"]): c for c in mapping["ignore_columns"]}
    report = {
        "mapping_id": mapping["mapping_id"],
        "source_file": Path(path).name,
        "sheet": sheet.title,
        "header_row": hr,
        "headers": headers,
        "banners": [],
        "markers": [],
        "skipped": Counter(),
        "flags": Counter(),
        "unresolved": defaultdict(Counter),
        "unmapped_columns": [],
        "unnamed_columns_with_data": [],
        "rows_seen": 0,
        "events": [],
    }
    for rn, cells in sheet.rows:
        if hr and rn < hr and any(nz(c) for c in cells):
            report["banners"].append({"row": rn, "text": " | ".join(str(c).strip() for c in cells if nz(c))})
    # unmapped columns check: header present in file but not in mapping.columns / ignore_columns
    data_rows = [(rn, cells) for rn, cells in sheet.rows if rn >= first_data]
    for i, h in enumerate(headers):
        k = nkey(h)
        has_data = any(i < len(cells) and nz(cells[i]) for _, cells in data_rows)
        if k not in spec_by_h and k not in ign and has_data:
            (report["unnamed_columns_with_data"] if h.startswith("col:") else report["unmapped_columns"]).append(h)
    if mapping.get("kind") != "leads":
        return {"leads": [], "report": report}

    leads = []
    batch_date = batch_label = None
    order = sorted(mapping["columns"], key=lambda c: 0 if c["to"] == "country_iso2" else 1)
    defaults = mapping.get("defaults", {})
    for rn, cells in data_rows:
        vals = [clean_text(cells[i] if i < len(cells) else None, cfg) for i in range(len(headers))]
        nonblank = [i for i, c in enumerate(cells) if nz(c)]
        if not nonblank:
            continue
        report["rows_seen"] += 1
        # --- section marker rows (single non-numeric cell in first populated column)
        if sm.get("enabled") and len(nonblank) == 1 and nonblank[0] <= sm.get("max_marker_column_index", 0):
            txt = str(cells[nonblank[0]]).strip()
            if not re.fullmatch(r"[\d.]+", txt):
                iso, notes = parse_date(txt, cfg)
                ev = {"row": rn, "text": txt, "date": iso, "notes": notes}
                if (
                    "limit" in txt.lower()
                ):  # e.g. "LinkedIn Weekly Connection Requests Limit" - an event, not a lead batch
                    ev["kind"] = "linkedin_limit_event"
                    report["events"].append(ev)
                    continue
                ev["kind"] = "date_banner" if iso else "label"
                report["markers"].append(ev)
                if iso:
                    batch_date = iso
                batch_label = txt
                continue
        by_h_raw = {nkey(h): cells[i] if i < len(cells) else None for i, h in enumerate(headers)}
        skip = None
        for rule in mapping.get("row_rules", []):
            if row_rule_hits(rule, by_h_raw):
                skip = rule
                break
        if skip:
            report["skipped"][skip["reason"]] += 1
            if skip.get("action") == "note":
                report["events"].append(
                    {"row": rn, "kind": "list_note", "text": " | ".join(str(c).strip() for c in cells if nz(c))}
                )
            continue
        ctx = Ctx(cfg, mapping)
        for k, v in defaults.get("fields", {}).items():
            ctx.set(k, v)
        for t in defaults.get("tags", []):
            ctx.add("tags", t)
        for spec in order:
            k = nkey(spec["source"])
            if k not in col_index:
                continue
            idx = col_index[k]
            v = vals[idx]
            if spec.get("use_hyperlink"):
                hl = sheet.hyperlinks.get((rn, idx + 1))
                if hl:
                    v = hl
                elif v is not None:
                    ctx.flag("hyperlink_missing_used_cell_text")
            if v is None:
                continue
            for vr in spec.get("value_rules", []):
                if re.search(vr["if_matches"], str(v), re.I):
                    if vr.get("flag"):
                        ctx.flag(vr["flag"])
                    if vr["action"] == "null":
                        v = None
                        break
            if v is None:
                continue
            for tname in spec.get("transforms", ["text"]):
                name, _, arg = tname.partition(":")
                v = TRANSFORMS[name](v, ctx, arg or None)
                if v is None:
                    break
            if v is not None:
                tgt = spec["to"]
                if tgt in ("tags",):
                    ctx.add("tags", v)
                else:
                    ctx.set(tgt, v)
        # section marker -> date
        if batch_label:
            ctx.rec.setdefault("_batch_label", batch_label)
        if batch_date and sm.get("enabled"):
            tgt = sm.get("date_target")
            if tgt:
                if ctx.get(tgt) is None:
                    ctx.set(tgt, batch_date)
                    if tgt.startswith("channels."):
                        ctx.set(tgt.rsplit(".", 1)[0] + ".date_source", "section_banner")
        if mapping.get("owner_account_from_owner") and ctx.get("owner"):
            for ch in ("linkedin",):
                if ctx.get(f"channels.{ch}"):
                    ctx.set(f"channels.{ch}.account", ctx.get("owner"))
        # a lead with no content at all is not a lead
        identity_keys = {"full_name", "first_name", "company_name", "company_linkedin_url", "linkedin_url", "email", "emails", "phones",
                         "instagram_handle", "instagram_url", "facebook_url", "google_maps_url", "website"}
        if not identity_keys & set(ctx.rec):
            # e.g. pre-filled template rows that only carry 'Message Sent / Email Not Sent': they would inflate the counts
            report["skipped"]["row_has_no_identity"] += 1
            report["events"].append({"row": rn, "kind": "no_identity_row", "text": "status only, no name / link / email / phone"})
            continue
        leads.append(finalize(cfg, mapping, ctx, Path(path).name, sheet.title, rn))
        for f in ctx.flags:
            report["flags"][f] += 1
        for kind, raw in ctx.unresolved:
            report["unresolved"][kind][raw] += 1
    report["unresolved"] = {k: dict(v) for k, v in report["unresolved"].items()}
    report["skipped"] = dict(report["skipped"])
    report["flags"] = dict(report["flags"])
    return {"leads": leads, "report": report}


# ------------------------------------------------------------------ finalize one lead
def _digest(text: str, length: int) -> str:
    """Short stable id (not used for security)."""
    return hashlib.sha1(text.encode("utf-8"), usedforsecurity=False).hexdigest()[:length]


def slug_name(s):
    return re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", str(s).lower())).strip("-")


def finalize(cfg, mapping, ctx, fname, sheet_title, rn):
    r = ctx.rec
    d = mapping.get("defaults", {})
    batch_label = r.pop("_batch_label", None)
    source_list = r.pop("source_list", None)
    # names
    if r.get("full_name") and not r.get("first_name"):
        toks = re.findall(r"[^\W\d_][\w'’-]*", r["full_name"], re.U)
        if len(toks) >= 2:
            r["first_name_guess"] = toks[0]
    # phones -> primary fields
    phones = r.get("phones", [])
    for p in phones:
        if p["e164"] and not r.get("phone_e164"):
            r["phone_e164"] = p["e164"]
        if p["e164"] and p["is_whatsapp"] and not r.get("whatsapp_e164"):
            r["whatsapp_e164"] = p["e164"]
        if p["e164"] and ctx.country and p["region"] and p["region"] != ctx.country:
            ctx.flag("phone_country_differs_from_lead_country")
    # email vs website domain
    em = r.get("email")
    if em and r.get("website_domain"):
        ed = em.split("@")[1]
        if (
            ed != r["website_domain"]
            and not r["website_domain"].endswith("." + ed)
            and not ed.endswith("." + r["website_domain"])
            and ed not in cfg.rules["email"]["free_providers"]
        ):
            ctx.flag("email_domain_differs_from_website")
    # tags: no website
    if d.get("compute_no_website"):
        if not r.get("website"):
            r.setdefault("tags", [])
            for t in ["no_website"] + (
                ["social_or_third_party_page_only"]
                if ("website_is_social_page" in ctx.flags or "website_is_third_party_page" in ctx.flags)
                else []
            ):
                if t not in r["tags"]:
                    r["tags"].append(t)
    # display name / lead type
    ln = r.get("full_name")
    disp = ln or r.get("company_name") or r.get("instagram_handle") or None
    if not disp and r.get("linkedin_slug"):
        disp = r["linkedin_slug"].replace("-", " ").title()
        ctx.flag("name_missing_used_linkedin_slug")
    if not disp and r.get("company_linkedin_url"):
        disp = r["company_linkedin_url"].rsplit("/", 1)[1].replace("-", " ").title()
        ctx.flag("name_missing_used_company_linkedin_slug")
    if not disp and r.get("email"):
        disp = r["email"]
        ctx.flag("name_missing_used_email")
    if not disp and phones:
        disp = phones[0]["e164"] or phones[0]["raw"]
        ctx.flag("name_missing_used_phone")
    r["display_name"] = disp or "(unnamed)"
    if ln:
        r["lead_type"] = "person"
    elif r.get("company_name"):
        r["lead_type"] = "business"  # company with only a first-name contact hint (edtech list) is still a business lead
    elif r.get("first_name"):
        r["lead_type"] = "person"
    else:
        r["lead_type"] = d.get("lead_type_if_no_name", "unknown")
    if r["lead_type"] == "unknown" or r["display_name"] == r.get("email"):
        ctx.flag("needs_enrichment_no_name")
    # emails list
    if r.get("email"):
        r.setdefault("emails", [])
        if r["email"] not in r["emails"]:
            r["emails"].insert(0, r["email"])
    # contact points
    cps = []
    if r.get("linkedin_url"):
        cps.append("linkedin")
    if r.get("email"):
        cps.append("email")
    if any(p["e164"] or p.get("national_digits") for p in phones):
        cps.append("phone")
    if r.get("whatsapp_e164"):
        cps.append("whatsapp")
    if r.get("instagram_handle") or r.get("instagram_url"):
        cps.append("instagram")
    if r.get("facebook_url"):
        cps.append("facebook")
    r["contact_points"] = cps
    # overall status
    r["overall_status"] = overall_status(cfg, r.get("channels", {}))
    # key / id
    r["lead_key"] = lead_key(r)
    r["lead_id"] = "ld_" + _digest(r["lead_key"] + "|" + mapping["mapping_id"] + "|" + str(rn), 12)
    r["flags"] = list(ctx.flags)
    r["provenance"] = {
        "mapping_id": mapping["mapping_id"],
        "source_file": fname,
        "source_sheet": sheet_title,
        "source_row": rn,
        "source_list": source_list,
        "batch_label": batch_label,
    }
    for k in ("notes",):
        if r.get(k):
            r[k] = r[k].strip()
    r.setdefault("tags", [])
    return r


def overall_status(cfg, channels):
    best = None
    for v in channels.values():
        s = v.get("status")
        if not s:
            continue
        kind = cfg.status_kind[s]
        if kind == "closed_negative":
            return s
        o = cfg.status_order[s]
        if o < 20 and (best is None or o > cfg.status_order[best]):
            best = s
    if best is None:
        for v in channels.values():
            if v.get("status"):
                return v["status"]
    return best


def lead_key(r):
    if r.get("linkedin_slug") and r.get("linkedin_url"):
        return "li:" + r["linkedin_slug"]
    if r.get("google_place_id"):
        return "place:" + r["google_place_id"]
    if r.get("instagram_handle"):
        return "ig:" + r["instagram_handle"]
    if r.get("email") and "email_generic" not in r.get("flags", []):
        return "em:" + r["email"]
    for p in r.get("phones", []):
        if p["e164"]:
            return "ph:" + p["e164"]
    if r.get("email"):
        return "em:" + r["email"]
    base = "|".join(
        [slug_name(r.get("full_name") or ""), slug_name(r.get("company_name") or ""), r.get("country_iso2") or ""]
    )
    return "weak:" + _digest(base, 10)


def strong_keys(r, flags, generic_local_parts):
    """Keys allowed to merge two records (R23, R24, R25). Generic/shared mailboxes are weak."""
    ks = []
    if r.get("linkedin_slug") and r.get("linkedin_url"):
        ks.append("li:" + r["linkedin_slug"])
    if r.get("company_linkedin_url") and r.get("lead_type") == "business":
        ks.append("cli:" + r["company_linkedin_url"].rsplit("/", 1)[1])
    if r.get("google_place_id"):
        ks.append("place:" + r["google_place_id"])
    if r.get("instagram_handle"):
        ks.append("ig:" + r["instagram_handle"])
    for e in r.get("emails", []):
        local = e.split("@")[0]
        if local not in generic_local_parts and "email_third_party" not in flags:
            ks.append("em:" + e)
    for p in r.get("phones", []):
        if p["e164"]:
            ks.append("ph:" + p["e164"])
    return ks


# ------------------------------------------------------------------ weekly report (activity)
def _col_value(hdr, cells, name):
    """Value of the first column whose normalized header contains `name`."""
    return next((cells[i] for i, h in enumerate(hdr) if h and name in h and i < len(cells)), None)


def parse_weekly_report(cfg, path, sheet_name):
    sheet = Sheet(path, sheet_name)
    blocks, cur, events = [], None, []
    hdr = None
    for rn, cells in sheet.rows:
        ne = [str(c).strip() for c in cells if nz(c)]
        if not ne:
            continue
        line = " ".join(ne)
        if line.upper().startswith("WEEKLY PROGRESS"):
            cur = {"title": line, "days": [], "declared_totals": None, "last_updated": None, "row": rn}
            blocks.append(cur)
            hdr = None
            continue
        if line.lower().startswith("report last updated"):
            if cur:
                cur["last_updated"] = line
            continue
        if cur is None:
            continue
        if "Date" in ne and any("Connection Requests" in x for x in ne):
            hdr = [nkey(c) if nz(c) else None for c in cells]
            continue
        if hdr is None:
            continue
        get = functools.partial(_col_value, hdr, cells)
        first = str(cells[0]).strip() if nz(cells[0]) else ""
        if first.lower() == "total" or any(str(c).strip().lower() == "total" for c in cells[:2] if nz(c)):
            nums = [t_int(c, Ctx(cfg, {}), None) if nz(c) and re.search(r"\d", str(c)) else None for c in cells]
            nums = [n for n in nums if n is not None]
            cur["declared_totals"] = {"row": rn, "numbers_in_order": nums}
            continue
        date_raw = get("date")
        if not nz(date_raw):
            continue
        iso, notes = parse_date(date_raw, cfg)
        day = {"row": rn, "date_raw": str(date_raw).strip(), "date": iso, "flags": []}
        for n in notes:
            day["flags"].append(n.split(":")[0])
        if iso and dt.date.fromisoformat(iso) > AS_OF + dt.timedelta(days=120):
            day["flags"].append("date_year_suspect")
            # suggest the year that keeps the same day/month and matches the weekday written in the cell (never applied automatically)
            wd_m = re.match(r"\s*([A-Za-z]{3})", str(date_raw))
            if wd_m and wd_m.group(1).lower() in WEEKDAYS:
                d0 = dt.date.fromisoformat(iso)
                for y in (AS_OF.year, AS_OF.year - 1, AS_OF.year + 1):
                    try:
                        cand = d0.replace(year=y)
                    except ValueError:
                        continue
                    if cand.weekday() == WEEKDAYS.index(wd_m.group(1).lower()):
                        day["date_suggested"] = cand.isoformat()
                        break
        for key, label in (
            ("totalconnectionrequestssent", "requests_sent"),
            ("acceptedmessagessent", "accepted_or_messages_sent"),
            ("meetingsbooked", "meetings_booked"),
            ("replied", "replied"),
            ("messageleftonseen", "left_on_seen"),
            ("notinterested", "not_interested"),
        ):
            raw = get(key)
            if not nz(raw):
                day[label] = None
                continue
            txt = str(raw).strip()
            if re.search(r"limit", txt, re.I):
                day[label] = None
                day["limit_hit"] = True
                events.append({"row": rn, "date": iso, "kind": "linkedin_limit_event", "text": txt})
                continue
            if "verified" in txt.lower():
                day[label] = None
                day["flags"].append(f"{label}_not_verified")
                continue
            n = t_int(txt, Ctx(cfg, {}), None)
            day[label] = n
            m = re.search(r"\((.*?)\)", txt)
            if m:
                day.setdefault("notes", {})[label] = m.group(1)
        note_name = next((str(cells[i]).strip() for i in range(8, len(cells)) if nz(cells[i])), None)
        if note_name:
            day["meeting_lead_name"] = note_name
        cur["days"].append(day)
    for b in blocks:
        comp = defaultdict(int)
        for d in b["days"]:
            for k in ("requests_sent", "accepted_or_messages_sent", "meetings_booked", "replied", "not_interested"):
                comp[k] += d.get(k) or 0
        b["computed_totals"] = dict(comp)
        dt_ = b["declared_totals"]
        if dt_:
            n = dt_["numbers_in_order"]
            names = ["requests_sent", "accepted_or_messages_sent", "meetings_booked", "replied", "not_interested"]
            b["declared_totals"]["by_name_guess"] = dict(zip(names, n, strict=True)) if len(n) == len(names) else None
            if len(n) == len(names):
                b["total_mismatches"] = {
                    k: {"declared": a, "computed": comp[k]} for k, a in zip(names, n, strict=True) if a != comp[k]
                }
    return {"blocks": blocks, "events": events}
