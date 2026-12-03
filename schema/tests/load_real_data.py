#!/usr/bin/env python3
"""Load the real normalised leads into a database that already has the schema + logic applied.

Usage: python3 schema/tests/load_real_data.py <dbname>   (connection: PGHOST, PGPORT, PGUSER, PGPASSWORD env vars)
"""
from __future__ import annotations

import argparse
import os
import hashlib
import re
import sys
import time
from pathlib import Path
from typing import Any

import psycopg
from psycopg.types.json import Jsonb

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "reference-python" / "tools"))
from jsonio import read_json  # noqa: E402

UPLOADS = Path("/mnt/user-data/uploads")
BATCH_SIZE = 200


def seed_reference(cur: psycopg.Cursor) -> dict[str, int]:
    users = {}
    for email, name, role in [("admin@example.test", "Admin", "admin"), ("manager@example.test", "Manager", "manager"), ("marketing@example.test", "Marketing", "marketing")]:
        cur.execute("insert into app_user (email, name, role) values (%s,%s,%s) on conflict (email) do update set name = excluded.name returning id", (email, name, role))
        users[role] = cur.fetchone()[0]
    for name in ("Wahaj", "Hamza", "Haseeb", "Wajeeha"):  # "Wajeeha" appears on 3 Hamza rows: unconfirmed, see SRS open questions
        cur.execute("insert into account (name, platform) values (%s,'linkedin') on conflict do nothing", (name,))
    sm = read_json(ROOT / "json-mapping/config/status_map.json")
    for s in sm["canonical"]:
        cur.execute("insert into status (code, label, sort_order, kind) values (%s,%s,%s,%s) on conflict (code) do nothing", (s["id"], s["label"], s["order"], s["kind"]))
    cur.execute("select code, id from status")
    ids = dict(cur.fetchall())
    for alias_norm, a in sm["aliases"].items():
        cur.execute("insert into status_alias (alias_norm, status_id, confidence) values (%s,%s,%s) on conflict do nothing", (alias_norm, ids[a["id"]], a["confidence"]))
    return users


def contact_points(lead: dict[str, Any], rules: dict[str, Any]) -> list[dict[str, Any]]:
    generic = set(rules["email"]["generic_local_parts"])
    third = set(rules["email"]["third_party_domains"])
    out: list[dict[str, Any]] = []
    for e in lead.get("emails", []):
        local, _, dom = e.partition("@")
        out.append({"kind": "email", "value_norm": e, "value_raw": e, "generic": local in generic or dom in third})
    for p in lead.get("phones", []):
        if p.get("e164"):
            out.append({"kind": "phone", "value_norm": p["e164"], "value_raw": p["raw"], "label": p.get("label")})
            if p.get("is_whatsapp"):
                out.append({"kind": "whatsapp", "value_norm": p["e164"], "value_raw": p["raw"]})
        elif p.get("national_digits") and len(p["national_digits"]) >= 5:
            out.append({"kind": "phone", "value_norm": "nat:" + p["national_digits"], "value_raw": p["raw"], "label": p.get("label")})
    if lead.get("instagram_handle"):
        out.append({"kind": "instagram", "value_norm": lead["instagram_handle"], "value_raw": lead["instagram_handle"]})
    if lead.get("facebook_url"):
        out.append({"kind": "facebook", "value_norm": lead["facebook_url"], "value_raw": lead["facebook_url"]})
    return out


def to_payload(lead: dict[str, Any], rules: dict[str, Any]) -> dict[str, Any]:
    prov = lead["provenance"]
    co_name = lead.get("company_name") or (lead["display_name"] if lead["lead_type"] == "business" else None)
    company = None
    if co_name:
        cslug = None
        if lead.get("company_linkedin_url"):
            cslug = lead["company_linkedin_url"].rsplit("/", 1)[1]
        company = {k: v for k, v in {
            "name": co_name, "linkedin_slug": cslug, "website": lead.get("website"), "website_domain": lead.get("website_domain"),
            "google_place_id": lead.get("google_place_id"), "address": lead.get("address"), "city": lead.get("city") if lead["lead_type"] == "business" else None,
            "country_iso2": lead.get("country_iso2") if lead["lead_type"] == "business" else None, "industry": lead.get("industry") if lead["lead_type"] == "business" else None,
            "about": lead.get("about"), "rating": lead.get("rating"), "review_count": lead.get("review_count"), "followers": lead.get("followers"),
            "website_status": lead.get("website_status"),
        }.items() if v is not None}
    channels: dict[str, Any] = {}
    for ch, v in lead.get("channels", {}).items():
        channels[ch] = {k: v.get(k) for k in ("status", "status_raw", "status_confidence", "date_contacted", "date_source")}
        if ch == "linkedin" and lead.get("linkedin_account"):
            channels[ch]["account"] = lead["linkedin_account"]
    payload = {
        "lead_type": lead["lead_type"], "full_name": lead.get("full_name"), "first_name": lead.get("first_name"), "last_name": lead.get("last_name"),
        "job_title": lead.get("job_title"), "display_name": lead["display_name"], "linkedin_slug": lead.get("linkedin_slug") if lead.get("linkedin_url") else None,
        "country_iso2": lead.get("country_iso2"), "city": lead.get("city"), "area": lead.get("area"), "region_state": lead.get("region_state"),
        "industry": lead.get("industry"), "fit_tier": lead.get("fit_tier"), "lead_strength": lead.get("lead_strength"),
        "suggested_pitch": lead.get("suggested_pitch"), "reply_text": lead.get("reply_text"), "notes": lead.get("notes"),
        "flags": lead.get("flags", []), "tags": lead.get("tags", []), "company": company, "contacts": contact_points(lead, rules), "channels": channels,
        "source": {"source_list": prov["source_list"], "file": prov["source_file"], "sheet": prov["source_sheet"], "row": prov["source_row"],
                   "batch_label": prov.get("batch_label"), "batch_date": None},
    }
    return {k: v for k, v in payload.items() if v not in (None, "")}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("db")
    ap.add_argument("--host", default=os.environ.get("PGHOST", "localhost"))
    ap.add_argument("--port", type=int, default=int(os.environ.get("PGPORT", "5432")))
    args = ap.parse_args()
    rules = read_json(ROOT / "json-mapping/config/value_rules.json")
    conn = psycopg.connect(host=args.host, port=args.port, dbname=args.db, user=os.environ.get("PGUSER", "postgres"), autocommit=False)
    with conn.cursor() as cur:
        users = seed_reference(cur)
        conn.commit()
        t0 = time.time()
        totals = {"added": 0, "merged": 0, "review": 0, "failed": 0, "replayed": 0}
        for mp in sorted((ROOT / "json-mapping/mappings").glob("*.mapping.json")):
            mapping = read_json(mp)
            lf = ROOT / f"data/normalized/{mapping['mapping_id']}.leads.json"
            if not lf.exists() or mapping["kind"] != "leads":
                continue
            leads = read_json(lf)
            if not leads:
                continue
            cur.execute("insert into mapping (mapping_id, version, body) values (%s,%s,%s) on conflict (mapping_id) do nothing", (mapping["mapping_id"], mapping["version"], Jsonb(mapping)))
            prov = leads[0]["provenance"]
            cur.execute("insert into source_list (name) values (%s) on conflict (lower(name)) do nothing", (prov["source_list"],))
            cur.execute("select id from source_list where lower(name) = lower(%s)", (prov["source_list"],))
            list_id = cur.fetchone()[0]
            src = next(p for p in UPLOADS.iterdir() if re.search(mapping["match"]["file_name_regex"], p.name))
            sha = hashlib.sha256(src.read_bytes()).hexdigest()
            cur.execute(
                "insert into import_batch (source_list_id, mapping_id, file_name, file_sha256, sheet_name, mode, started_by) values (%s,%s,%s,%s,%s,'initial',%s) returning id",
                (list_id, mapping["mapping_id"], prov["source_file"], sha, prov["source_sheet"] or mapping["mapping_id"], users["manager"]))
            batch = cur.fetchone()[0]
            conn.commit()
            payloads = [to_payload(lead, rules) for lead in leads]
            for i in range(0, len(payloads), BATCH_SIZE):
                cur.execute("select import_apply_batch(%s, %s, %s)", (batch, Jsonb(payloads[i:i + BATCH_SIZE]), users["manager"]))
                res = cur.fetchone()[0]
                conn.commit()
                for k, v in res.items():
                    totals[k] += v
            cur.execute("update import_batch set state='committed', committed_at=now() where id=%s", (batch,))
            conn.commit()
            print(f"{mapping['mapping_id']:34} rows={len(payloads):4}")
        print("TOTALS", totals, f"in {time.time() - t0:.1f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
