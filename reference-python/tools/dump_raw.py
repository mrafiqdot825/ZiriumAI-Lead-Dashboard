#!/usr/bin/env python3
"""Stage 0: dump every sheet of every upload to data/raw/*.json (no interpretation, Excel row numbers kept).

Usage: python3 reference-python/tools/dump_raw.py <project_root> [uploads_dir]
"""

from __future__ import annotations

import csv
import datetime as dt
import hashlib
import re
import sys
from pathlib import Path
from typing import Any

import openpyxl
from jsonio import write_json
from openpyxl.utils import get_column_letter

BLANK = (None, "")


def cell_value(v: Any) -> Any:
    return v.isoformat() if isinstance(v, (dt.datetime, dt.date)) else v


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


def strip_upload_prefix(name: str) -> str:
    """Uploads arrive as '<8 hex>-<original name>'."""
    return re.sub(r"^[0-9a-f]{8}-", "", name)


def sheet_items(path: Path) -> list[tuple[str, list[list[Any]], dict[str, str], dict[str, str]]]:
    if path.suffix.lower() == ".csv":
        with path.open(encoding="utf-8-sig", newline="") as fh:
            return [("csv", [list(r) for r in csv.reader(fh)], {}, {})]
    values_wb = openpyxl.load_workbook(path, data_only=True)
    formula_wb = openpyxl.load_workbook(path)
    items = []
    for ws in values_wb.worksheets:
        rows = [[cell_value(c) for c in r] for r in ws.iter_rows(values_only=True)]
        formulas: dict[str, str] = {}
        links: dict[str, str] = {}
        for row in formula_wb[ws.title].iter_rows():
            for c in row:
                if isinstance(c.value, str) and c.value.startswith("="):
                    formulas[c.coordinate] = c.value
                if c.hyperlink and c.hyperlink.target:
                    links[c.coordinate] = c.hyperlink.target
        items.append((ws.title, rows, formulas, links))
    return items


def main(root: Path, uploads: Path) -> None:
    out = root / "data/raw"
    out.mkdir(parents=True, exist_ok=True)
    index: list[dict[str, Any]] = []
    seen_md5: dict[str, str] = {}
    for p in sorted(uploads.iterdir()):
        if p.suffix.lower() not in (".xlsx", ".csv"):
            continue
        md5 = hashlib.md5(p.read_bytes(), usedforsecurity=False).hexdigest()
        clean = strip_upload_prefix(p.name)
        if md5 in seen_md5:
            index.append({"file": clean, "original_upload_name": p.name, "duplicate_of": seen_md5[md5], "md5": md5})
            continue
        seen_md5[md5] = clean
        sheets = []
        for title, rows, formulas, links in sheet_items(p):
            while rows and all(c in BLANK for c in rows[-1]):
                rows.pop()
            kept = [
                {"row": i, "cells": {get_column_letter(j + 1): c for j, c in enumerate(r) if c not in BLANK}}
                for i, r in enumerate(rows, 1)
                if any(c not in BLANK for c in r)
            ]
            fn = f"{slug(Path(clean).stem)}__{slug(title)}.json"
            doc = {
                "source_file": clean,
                "sheet": None if title == "csv" else title,
                "md5": md5,
                "row_count_nonblank": len(kept),
                "max_row": len(rows),
                "note": "cells keyed by Excel column letter; blank cells omitted; 'row' is the Excel row number",
                "formulas": formulas,
                "hyperlink_targets": links,
                "rows": kept,
            }
            write_json(out / fn, doc, indent=1)
            sheets.append({"sheet": doc["sheet"], "json": fn, "nonblank_rows": len(kept)})
        index.append({"file": clean, "original_upload_name": p.name, "md5": md5, "sheets": sheets})
    write_json(out / "_index.json", {"_about": "Index of raw dumps. Exact duplicates are listed once.", "files": index})
    print(f"{sum(len(f.get('sheets', [])) for f in index)} sheet dumps written to {out}")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]) if len(sys.argv) > 2 else Path(sys.argv[1]).resolve() / "data/source-files")
