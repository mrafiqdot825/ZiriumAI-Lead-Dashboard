"""Golden tests on the real uploaded files. Skipped when the uploads are not present."""
import json
from pathlib import Path

import pytest
from jsonio import read_json

ROOT = Path(__file__).resolve().parent.parent.parent
GOLDEN_LEADS = {
    "shagufta.wahaj_linkedin": 618,
    "shagufta.hamza_linkedin": 169,
    "shagufta.emails": 169,
    "us_eventplanners.leads": 272,
    "restaurants_lahore.csv": 143,
    "clean_email_list.emails": 545,
}


@pytest.mark.parametrize(("mid", "count"), GOLDEN_LEADS.items())
def test_lead_counts(mid, count):
    f = ROOT / f"data/normalized/{mid}.leads.json"
    if not f.exists():
        pytest.skip("run tools/build_all.py first")
    assert len(read_json(f)) == count


def test_every_mapping_file_is_valid_json_and_schema():
    import jsonschema

    schema = read_json(ROOT / "json-mapping/format/mapping.schema.json")
    for f in (ROOT / "json-mapping/mappings").glob("*.mapping.json"):
        jsonschema.validate(read_json(f), schema)


def test_no_problems_reported():
    f = ROOT / "data/reports/problems.json"
    if not f.exists():
        pytest.skip("run tools/build_all.py first")
    assert json.loads(f.read_text()) == []


def test_every_mapped_column_exists_in_alias_or_has_target():
    aliases = read_json(ROOT / "json-mapping/config/field_aliases.json")["fields"]
    assert "linkedin_url" in aliases
    for f in (ROOT / "json-mapping/mappings").glob("*.mapping.json"):
        for col in read_json(f)["columns"]:
            assert col["to"], f"{f.name}: {col['source']} has no target"
