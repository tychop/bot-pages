# EV-overzicht NL 2027

Build pipeline for the static page in the parent folder `ev-overzicht/`.

- `../index.html`, `../data.json`, `../img/*.webp` – published static page. Served at `https://tychop.github.io/bot-pages/ev-overzicht/`. Needs a web server (`fetch` of `data.json`); it does not work as a local `file://` document.
- `update.py` – refetches EV Database NL and RDW Open Data and rebuilds `../data.json` plus `../img/`.
- `rdw_rules.py` – matching rules from each EV Database version to RDW registrations (brand, trade name, type/variant, peak power).
- `landen.py` – country of origin per brand.
- `build_data.py` – builds `../data.json` (and local `ev_data.json` / `ev_data.csv`) from the fetched files.
- `sources_meta.json` – consultation dates written into `data.json`.

Working files stay in this folder and are gitignored: `raw/`, `rdw/` (CSVs and `bev_recs.pkl`), `img_2x/`, `img_large/`, `evdb_list.json`, `evdb_details.json`, `ev_data.json`, `ev_data.csv`, `update_report.txt`, and Python caches.

Requires Python 3 and Pillow (`python3 -m pip install Pillow`).

## Weekly refresh

From the repository root:

```
cd ev-overzicht/_build && python3 update.py
```

That command refetches both sources, writes `../data.json` and `../img/`, and prints a report. The same report is saved as `update_report.txt` in this folder.

Options: `--no-fetch` (rebuild only from files already downloaded), `--skip-rdw` (keep existing `rdw/*.csv`).

After a refresh, new versions that still have no RDW matching rule get nominal power `onbekend` and are listed in `update_report.txt` (add a rule in `rdw_rules.py` by hand). Then commit the updated `data.json`, `img/`, and any pipeline changes, and open a pull request.

Do not commit raw downloads, RDW CSVs, pickles, or caches under `_build/`.
