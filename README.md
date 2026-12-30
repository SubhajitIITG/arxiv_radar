# Flavor Radar: a daily arXiv digest for flavor physics, EFT, neutrinos, DM and baryogenesis

**▶ Open the app: https://subhajitiitg.github.io/arxiv_radar/**

A static website (GitHub Pages) that downloads every new **hep-ph**, **hep-ex** and **hep-lat** paper from arXiv each day, cross-lists included. It then sorts each paper into these research areas:

| Area | Covers (examples) |
|---|---|
| **Flavor / B physics** | B, D, K decays, CKM, R(D\*), R(K), b→sℓℓ, b→sνν̄, LFU, LFV, CP violation, muon g−2, EDMs |
| **EFT** | SMEFT, LEFT/WET, HEFT, HQET, NRQCD, SCET, ChPT, νSMEFT, matching and running, dimension-8 |
| **Neutrino physics** | Oscillations, mass ordering, 0νββ, seesaw, sterile neutrinos/HNLs, NSI, CEvNS, flavor symmetries |
| **Dark matter** | WIMPs, freeze-in, axions/ALPs, dark sectors, direct and indirect detection, ultralight DM, PBHs |
| **Baryogenesis** | Leptogenesis, electroweak baryogenesis, phase transitions and GWs, Affleck–Dine |

## Features

* **Installable reading app (PWA):** add it to your phone's home screen or install it from Chrome. It works offline with papers already loaded.
* **Today:** a front page for each day. Your top match is the lead story, followed by more papers for you, new papers citing your group's work, and the rest of the day by area, collapsed to titles.
* **Short research tags** such as `b→cτν`, `SMEFT`, `0νββ`, `EDM`, `LCSR`, `lattice` and `exp`, plus **Aim / Result** lines taken from the abstract.
* **Today:** a dashboard for each day with tabs for For you, All, Flavor, EFT, Neutrino, Dark matter, Baryogenesis and **Full arXiv** (every hep-ph/ex/lat paper of the day). Each area has sub-topic filters such as `SMEFT`, `matching/RGE`, `LHCb/Belle` or `0νββ`. A side panel shows the best paper from each area, new citations of your work and just-published papers.
* **Published:** new papers in your areas from **PRL, PRD, JHEP, EPJC, PLB and Nucl. Phys. B**. These are checked daily against what each journal published (via Crossref, linked to arXiv/INSPIRE) and against arXiv papers that gained one of these journal references.
* **For you:** papers ranked against your research themes (`scripts/my_profile.py`), papers citing your work (INSPIRE), and papers by people you follow.
* **Library:** save papers, mark them To read / Reading / Done, write notes on any paper, export BibTeX, and back up or restore everything as a JSON file.
* **AI assistant (Claude):**
  * *Summarise*: the paper's main theme with key phrases highlighted, key points, methods, and how it relates to your work.
  * *Read full paper*: the same summary from the arXiv full text.
  * *Brief me*: a morning briefing on the day's papers.

  It uses your own Anthropic API key, which is stored only in your browser (Settings).
* **Trends:** hot topics per month with pace-adjusted change, your themes, areas over time, rising phrases and the most-cited papers.
* **Search:** any month range, area, tag, or "for you only", with BibTeX export.

## How it works

```
.github/workflows/update.yml   cron every 2 hours (at :17 UTC) → runs scripts/update.py → commits data/
scripts/update.py              arXiv API fetch, merge, INSPIRE citations, monthly stats
scripts/classify.py            keyword rules for areas + sub-topics, key-point extraction
data/papers/YYYY-MM.json       papers in your research areas, per month
data/other/YYYY-MM.json        all other hep-ph/ex/lat papers ("Full arXiv")
data/published/YYYY-MM.json    journal publications in your areas (scripts/published.py)
data/stats.json, index.json    hot-topic statistics and month index
index.html, assets/, sw.js     the app (no build step), manifest.webmanifest for install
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
