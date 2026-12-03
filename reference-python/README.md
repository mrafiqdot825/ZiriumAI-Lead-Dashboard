# reference-python/ — the original Python engine (test oracle only)

This is **not deployed**. It is the first implementation of the import rules. It is kept for two reasons: it generates the JSON in `json-mapping/`, and it produces the golden output (`data/normalized/`) that the Node engine in `engine/` must match exactly.

| File | What it does |
| --- | --- |
| `tools/engine.py` | The rule engine (transforms, row pipeline, dedupe keys, weekly report parser) |
| `tools/build_all.py` | Runs every mapping on `data/source-files/` and writes `data/normalized`, `data/reports`, `data/register_preview.json` |
| `tools/dump_raw.py` | Dumps every sheet to `data/raw/` |
| `tools/build_mappings.py`, `tools/spec_config.py` | Generate `json-mapping/mappings/` and `json-mapping/config/` + `format/` |
| `tests/` | 46 tests: transforms, golden lead counts, every mapping valid against its schema |

## Use

```bash
cd reference-python
pip install openpyxl phonenumbers pycountry jsonschema pytest
python -m pytest                                        # 46 tests
python tools/build_all.py ..                            # regenerate the golden output (inputs: ../data/source-files)
```

After regenerating the golden output, run `cd ../engine && npm test`. If a parity test fails, the two engines disagree and the difference must be explained before anything is deployed.
