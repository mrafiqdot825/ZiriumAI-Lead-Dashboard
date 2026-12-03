# data/ — your real files and the results

| Folder / file | What it is | How to use it |
| --- | --- | --- |
| `source-files/` | Your 13 original Excel and CSV files (read-only copies) | Input for both engines and for the parity test. Add new test files here |
| `raw/` | Each sheet dumped to JSON exactly as it was (headers, rows) | What `build_mappings.py` reads to write the mapping files |
| `normalized/` | Clean leads, one file per mapping, plus `weekly_report.activity.json` | **Golden output from the Python engine.** The Node engine must reproduce it exactly |
| `reports/` | `mapping_runs.json`, `unresolved_values.json`, `flag_counts.json`, `dedupe_preview.json`, `problems.json` | Read after every run: unknown statuses/countries, data-quality flags, possible duplicates |
| `register_preview.json` | The merged register preview (2,088 unique leads) | See what the register would look like before the database |
| `engine-output/` | (created when you run the Node CLI without `--out`) | Node engine output; safe to delete |

These files contain your real lead data (names, emails, phone numbers). Do not publish this folder or put it in a public repository.
