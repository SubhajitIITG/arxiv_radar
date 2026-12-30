#!/usr/bin/env python3
"""
Build the long-term archive in a second repository (arxiv_radar_archive).

  python scripts/archive.py --archive ../arxiv_radar_archive --start-year 2000 --end 2026-05-31

Routing of each fetched paper:
  in the research areas and before SPLIT (2016-01)  -> archive/data/papers/YYYY-MM.json
  outside the research areas (any date)             -> archive/data/other/YYYY-MM.json   ("Full arXiv")
  in the research areas from SPLIT onwards          -> skipped (the main repository keeps those)

Also writes archive/data/stats.json, index.json, index/YYYY.json and index_other/YYYY.json.
The archive is static history; the main site reads it from
https://subhajitiitg.github.io/arxiv_radar_archive/ .
"""
import argparse
import collections
import datetime as dt
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import update as U  # noqa: E402

SPLIT = "2016-01"
LITE_DROP = ("scores", "why", "watch", "subtopics")


def route_and_save(papers):
    rel, oth = collections.defaultdict(dict), collections.defaultdict(dict)
    for p in papers:
        p, ok = U.enrich(p)
        m = p["date"][:7]
        if ok:
            if m < SPLIT:
                rel[m][p["id"]] = p
        else:
            for k in LITE_DROP:  # keep "other" records small
                if not p.get(k):
                    p.pop(k, None)
            oth[m][p["id"]] = p
    for m in sorted(set(rel) | set(oth)):
        if rel[m]:
            old = U.load_month(m)
            old.update(rel[m])
            U.save_month(m, old)
        if oth[m]:
            old = U.load_month(m, U.OTHER)
            old.update(oth[m])
            U.save_month(m, old, U.OTHER)
        U.log(f"  {m}: {len(rel[m])} in areas, {len(oth[m])} other")


def reclassify_archive():
    """Re-tag every archive paper with the current rules (run after editing scripts/classify.py), so papers
    before 2016 follow the same rules as the main site. In-area papers stay in papers/ only before SPLIT;
    everything else is kept in other/, never dropped."""
    months = sorted({f.stem for f in U.PAPERS.glob("*.json")} | {f.stem for f in U.OTHER.glob("*.json")})
    moved = 0
    for m in months:
        rel_old, oth_old = U.load_month(m), U.load_month(m, U.OTHER)
        rel, oth = {}, {}
        for pid, p in {**oth_old, **rel_old}.items():
            q, ok = U.enrich(p)
            if ok and m < SPLIT:
                rel[pid] = q
            else:
                for k in LITE_DROP:
                    if not q.get(k):
                        q.pop(k, None)
                oth[pid] = q
        moved += len(set(rel) - set(rel_old)) + len(set(rel_old) - set(rel))
        if rel or rel_old:
            U.save_month(m, rel)
        if oth or oth_old:
            U.save_month(m, oth, U.OTHER)
    U.log(f"archive re-tagged: {len(months)} months, {moved} papers moved between areas and other")


def other_year_index():
    d = U.DATA / "index_other"
    d.mkdir(exist_ok=True)
    years = collections.defaultdict(list)
    days = collections.Counter()
    for f in sorted(U.OTHER.glob("*.json")):
        for p in json.loads(f.read_text()):
            days[p["date"]] += 1
            years[p["date"][:4]].append([p["id"], p["date"], p["title"], ", ".join(p["authors"][:3]) + (" et al." if len(p["authors"]) > 3 else ""),
                                         p.get("topics", ["other"]), p.get("tags", []), p.get("match", 0), 0, p.get("primary", ""), p.get("subtopics", [])])
    for y, rows in years.items():
        rows.sort(key=lambda r: r[1], reverse=True)
        (d / f"{y}.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
    return sorted(years), dict(sorted(days.items()))


def finalize():
    months, stats = U.build_stats()
    oyears, odays = other_year_index()
    idx = {
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "split": SPLIT,
        "months": [{"month": m, "total": stats[m]["total"]} for m in months],
        "years": U.write_year_index(),
        "other_years": oyears,
        "other_months": sorted(f.stem for f in U.OTHER.glob("*.json")),
        "other_days": odays,
        "published": [{"month": f.stem, "total": len(json.loads(f.read_text()))} for f in sorted((U.DATA / "published").glob("*.json"))],
    }
    (U.DATA / "index.json").write_text(json.dumps(idx, ensure_ascii=False, separators=(",", ":")))
    U.log(f"archive: {len(months)} months in areas, {len(idx['other_months'])} months of other papers")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--archive", required=True, type=pathlib.Path)
    ap.add_argument("--start-year", type=int, default=2000)
    ap.add_argument("--end", type=dt.date.fromisoformat, default=dt.date(2026, 5, 31))
    ap.add_argument("--finalize-only", action="store_true")
    ap.add_argument("--reclassify", action="store_true", help="re-tag all archive papers with the current rules")
    ap.add_argument("--cite", action="store_true", help="refresh INSPIRE citations for archive papers")
    ap.add_argument("--cite-missing", action="store_true", help="only papers without a citation count")
    a = ap.parse_args()
    U.DATA = a.archive.resolve() / "data"
    U.PAPERS = U.DATA / "papers"
    U.OTHER = U.DATA / "other"
    U.PAPERS.mkdir(parents=True, exist_ok=True)
    U.OTHER.mkdir(parents=True, exist_ok=True)
    U.CHUNK_DAYS = 31
    if a.reclassify:
        reclassify_archive()
    elif not a.finalize_only:
        for y in range(a.start_year, a.end.year + 1):
            s, e = dt.date(y, 1, 1), min(dt.date(y, 12, 31), a.end)
            U.log(f"=== {y}")
            route_and_save(U.fetch(s, e))
    if a.cite or a.cite_missing:
        U.refresh_citations(sorted(f.stem for f in U.PAPERS.glob("*.json")), only_missing=a.cite_missing)
    finalize()


if __name__ == "__main__":
    main()
