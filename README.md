# Flavor Radar: a daily arXiv digest for flavor physics, EFT, neutrinos, DM and baryogenesis

A static website (GitHub Pages) that downloads every new **hep-ph**, **hep-ex** and **hep-lat** paper from arXiv each day, cross-lists included. It then sorts each paper into these research areas:

| Area | Covers (examples) |
|---|---|
| **Flavor / B physics** | B, D, K decays, CKM, R(D\*), R(K), b→sℓℓ, b→sνν̄, LFU, LFV, CP violation, muon g−2, EDMs |
| **EFT** | SMEFT, LEFT/WET, HEFT, HQET, NRQCD, SCET, ChPT, νSMEFT, matching and running, dimension-8 |
| **Neutrino physics** | Oscillations, mass ordering, 0νββ, seesaw, sterile neutrinos/HNLs, NSI, CEvNS, flavor symmetries |
| **Dark matter** | WIMPs, freeze-in, axions/ALPs, dark sectors, direct and indirect detection, ultralight DM, PBHs |
| **Baryogenesis** | Leptogenesis, electroweak baryogenesis, phase transitions and GWs, Affleck–Dine |

## Features

* **Daily** page: papers grouped by main topic, each with **key points** (an *aim* and a *result* sentence taken from the abstract) and a **citation summary**. The citation summary shows the INSPIRE citation count, a `\cite{texkey}` you can copy, the journal reference, and a **Cite** button that fetches the BibTeX.
* **Browse & search**: pick any **month-to-month range** (for example, all EFT papers from Jun 2026 to Nov 2026), then filter by area, sub-topic, archive, minimum citations or free text. You can sort the results, export them as BibTeX, or share the search as a link.
* **Hot topics**: monthly analysis. It shows the hottest and fastest-rising sub-topics, a ranking against the previous month, area trends over 12 months, trending phrases, the most-cited papers and the most active authors.
* **Reading list**: star papers and export them as BibTeX. The list is stored in your browser.
* Light/dark theme, LaTeX rendering (KaTeX), works on mobile.

## How it works

```
.github/workflows/update.yml   daily cron (03:17 UTC) → runs scripts/update.py → commits data/
scripts/update.py              arXiv API fetch, merge, INSPIRE citations, monthly stats
scripts/classify.py            keyword rules for areas + sub-topics, key-point extraction
data/papers/YYYY-MM.json       relevant papers per month
data/stats.json, index.json    hot-topic statistics and month index
index.html, assets/            the website (no build step)
```

## Setup (one time)

1. Push this folder to a GitHub repository.
2. **Settings → Pages → Build and deployment**: Source *Deploy from a branch*, Branch `main`, folder `/ (root)`.
3. **Settings → Actions → General → Workflow permissions**: *Read and write permissions*.
4. The site is at `https://<user>.github.io/<repo>/`. The workflow runs every day. You can also start it by hand from **Actions → Update arXiv data → Run workflow**, which accepts optional backfill dates, a *reclassify* option and a full citation refresh.

## Tuning the classifier

Edit the regex lists in `scripts/classify.py`. Each rule has a weight; title matches count three times as much. A paper joins an area when its score reaches `THRESHOLD` (3). After editing, run the workflow with **reclassify** ticked, or run it locally:

```bash
python scripts/update.py --no-fetch --reclassify --cite-months -1
```

Backfill older months locally:

```bash
python scripts/update.py --start 2026-01-01 --end 2026-05-31 --cite-months 0
```

Note: GitHub pauses scheduled workflows in repositories with no activity for 60 days. The daily data commits normally keep the repository active. If the schedule is ever paused, re-enable it from the Actions tab.
