#!/usr/bin/env python3
"""Run every mapping on the real files -> data/normalized/*.json, validate, build dedupe preview + reports.

Usage: python3 reference-python/tools/build_all.py <project_root> [uploads_dir]   (default uploads_dir: <project_root>/data/source-files)
"""

from __future__ import annotations

import logging
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import engine
import jsonschema
from jsonio import read_json, write_json

log = logging.getLogger("build_all")
Lead = dict[str, Any]


def find_file(uploads: Path, regex: str) -> Path | None:
    matches = sorted(p for p in uploads.iterdir() if re.search(regex, p.name))
    return matches[0] if matches else None


def norm_name(s: str | None) -> str:
    return re.sub(r"[^a-z]", "", (s or "").lower())


class UnionFind:
    def __init__(self) -> None:
        self.parent: dict[str, str] = {}

    def find(self, x: str) -> str:
        self.parent.setdefault(x, x)
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: str, b: str) -> None:
        self.parent[self.find(a)] = self.find(b)


def run_one(
    cfg: engine.Config, mapping: dict, path: Path, validator: jsonschema.Draft202012Validator, problems: list
) -> tuple[list[Lead], dict]:
    mid = mapping["mapping_id"]
    if mapping["kind"] == "activity_report":
        activity = engine.parse_weekly_report(cfg, path, mapping["match"]["sheet_name"])
        write_json(cfg.root / "data/normalized/weekly_report.activity.json", activity)
        res = engine.run_mapping(cfg, mapping, path)
        res["report"]["activity_blocks"] = len(activity["blocks"])
    else:
        res = engine.run_mapping(cfg, mapping, path)
    report, leads = res["report"], res["leads"]
    if not mapping["layout"]["headerless"]:
        score = engine.fingerprint_score(mapping, engine.Sheet(path, mapping["match"]["sheet_name"]))
        report["fingerprint_score"] = round(score, 2)
        if score < mapping["match"]["min_fingerprint_ratio"]:
            problems.append({"mapping": mid, "problem": f"header fingerprint {score:.2f} below threshold"})
    bad = 0
    for lead in leads:
        errors = list(validator.iter_errors(lead))
        if errors:
            bad += 1
            if bad <= 3:
                problems.append(
                    {
                        "mapping": mid,
                        "row": lead["provenance"]["source_row"],
                        "problem": errors[0].message[:200],
                        "path": list(errors[0].absolute_path),
                    }
                )
    report["schema_errors"] = bad
    report["unmapped_columns_with_data"] = report.pop("unmapped_columns") + report.pop("unnamed_columns_with_data")
    write_json(cfg.root / f"data/normalized/{mid}.leads.json", leads, indent=1)
    return leads, report


def build_register(cfg: engine.Config, leads: list[Lead]) -> tuple[list[dict], list[dict], list[dict]]:
    """Merge on strong keys only. A group is NOT merged when it holds two different LinkedIn slugs or two different person names."""
    uf = UnionFind()
    owner: dict[str, str] = {}
    for lead in leads:
        uf.find(lead["lead_id"])
        for key in engine.strong_keys(lead, lead["flags"], cfg.generic_local_parts):
            if key in owner:
                uf.union(lead["lead_id"], owner[key])
            else:
                owner[key] = lead["lead_id"]
    groups: dict[str, list[Lead]] = defaultdict(list)
    for lead in leads:
        groups[uf.find(lead["lead_id"])].append(lead)
    register: list[dict] = []
    conflicts: list[dict] = []
    for members in groups.values():
        slugs = {m["linkedin_slug"] for m in members if m.get("linkedin_slug")}
        names = {norm_name(m.get("full_name")) for m in members if m.get("full_name")}
        if len(slugs) > 1 or len(names) > 1:
            conflicts.append(
                {
                    "lead_ids": [m["lead_id"] for m in members],
                    "slugs": sorted(slugs),
                    "names": sorted(names),
                    "reason": "shared key but different people - kept separate, needs human review",
                }
            )
            register.extend({"merged_from": [m["lead_id"]], "record": m} for m in members)
            continue
        register.append(
            {
                "merged_from": [m["lead_id"] for m in members],
                "record": members[0],
                "sources": sorted({m["provenance"]["mapping_id"] for m in members}),
                "rows": len(members),
            }
        )
    by_name: dict[str, list[dict]] = defaultdict(list)
    for entry in register:
        n = norm_name(entry["record"].get("full_name"))
        if len(n) > 5:
            by_name[n].append(entry)
    review = [
        {
            "name": entries[0]["record"]["display_name"],
            "candidates": [
                {
                    "lead_id": e["record"]["lead_id"],
                    "mapping": e["record"]["provenance"]["mapping_id"],
                    "row": e["record"]["provenance"]["source_row"],
                    "has_linkedin": bool(e["record"].get("linkedin_url")),
                    "email": e["record"].get("email"),
                }
                for e in entries
            ],
        }
        for entries in by_name.values()
        if len(entries) > 1
    ]
    return register, conflicts, review


def main(root: Path, uploads: Path) -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    cfg = engine.Config(root)
    validator = jsonschema.Draft202012Validator(read_json(root / "json-mapping/format/lead.schema.json"))
    map_schema = read_json(root / "json-mapping/format/mapping.schema.json")
    for sub in ("data/normalized", "data/reports"):
        (root / sub).mkdir(parents=True, exist_ok=True)

    all_leads: list[Lead] = []
    reports: list[dict] = []
    problems: list[dict] = []
    unresolved: dict[str, Counter] = defaultdict(Counter)
    summary = []
    for mp in sorted((root / "json-mapping/mappings").glob("*.mapping.json")):
        mapping = read_json(mp)
        try:
            jsonschema.validate(mapping, map_schema)
        except jsonschema.ValidationError as exc:
            problems.append(
                {"mapping": mapping.get("mapping_id", mp.name), "problem": "mapping file invalid: " + exc.message}
            )
            continue
        path = find_file(uploads, mapping["match"]["file_name_regex"])
        if path is None:
            problems.append({"mapping": mapping["mapping_id"], "problem": "source file not found"})
            continue
        try:
            leads, report = run_one(cfg, mapping, path, validator, problems)
        except (KeyError, ValueError, OSError) as exc:  # one broken mapping must not hide the others
            log.exception("mapping %s failed", mapping["mapping_id"])
            problems.append({"mapping": mapping["mapping_id"], "problem": f"run failed: {exc!r}"})
            continue
        for kind, values in report["unresolved"].items():
            unresolved[kind].update(values)
        all_leads += leads
        reports.append(report)
        summary.append(
            (
                mapping["mapping_id"],
                path.name,
                report["rows_seen"],
                len(leads),
                sum(report["skipped"].values()),
                report["schema_errors"],
                report["unmapped_columns_with_data"],
            )
        )

    register, conflicts, review = build_register(cfg, all_leads)
    flag_counts = Counter(f for lead in all_leads for f in lead["flags"])
    write_json(
        root / "data/reports/dedupe_preview.json",
        {
            "total_rows_after_mapping": len(all_leads),
            "unique_by_strong_key": len(register),
            "conflicts": conflicts,
            "name_only_review_candidates": len(review),
            "review_list": review[:300],
        },
        indent=1,
    )
    write_json(root / "data/reports/mapping_runs.json", reports, indent=1)
    write_json(
        root / "data/reports/unresolved_values.json", {k: dict(v.most_common()) for k, v in unresolved.items()}, indent=1
    )
    write_json(root / "data/reports/problems.json", problems, indent=1)
    write_json(root / "data/reports/flag_counts.json", dict(flag_counts.most_common()), indent=1)
    write_json(root / "data/register_preview.json", [e["record"] for e in register], indent=1)

    print(f"{'mapping':34}{'file':36}{'rows':>5}{'leads':>6}{'skip':>5}{'bad':>4}  unmapped")
    for s in summary:
        print(f"{s[0]:34}{s[1][:34]:36}{s[2]:>5}{s[3]:>6}{s[4]:>5}{s[5]:>4}  {s[6]}")
    print(
        f"TOTAL rows->leads {len(all_leads)}  unique {len(register)}  conflicts {len(conflicts)}  name-review {len(review)}  problems {len(problems)}"
    )
    print("unresolved:", {k: dict(v.most_common(8)) for k, v in unresolved.items()})
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]) if len(sys.argv) > 2 else Path(sys.argv[1]).resolve() / "data/source-files"))
