#!/usr/bin/env python3
"""
Backfill the journal tracker (data/published) month by month.

  python scripts/published_backfill.py --from 2016-12 --to 2026-08 --archive ../arxiv_radar_archive

Uses Crossref (by journal ISSN) + INSPIRE (DOI -> arXiv id) and reuses the classification of the
arXiv version from the stored papers (main repo and archive). Months already done are recorded in
data/cache/published_backfill.json, so an interrupted run resumes where it stopped.
"""
import argparse
import calendar
import datetime as dt
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import published  # noqa: E402
import update as U  # noqa: E402


def months(a, b):
    y, m = map(int, a.split("-"))
    while f"{y:04d}-{m:02d}" <= b:
        yield f"{y:04d}-{m:02d}"
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)


def write_archive_index(out):
    """Add the journal months to the archive's index.json (read by the website and the app)."""
    f = out / "index.json"
    idx = json.loads(f.read_text()) if f.exists() else {}
    idx["published"] = archive_published(out)
    f.write_text(json.dumps(idx, ensure_ascii=False, separators=(",", ":")))


def archive_published(out):
    res = []
    for f in sorted((out / "published").glob("*.json")):
        lst = json.loads(f.read_text())
        c = {}
        for x in lst:
            c[x["pub"]] = c.get(x["pub"], 0) + 1
        res.append({"month": f.stem, "total": len(lst), "journals": c})
    return res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="start", required=True)
    ap.add_argument("--to", dest="end", required=True)
    ap.add_argument("--archive", type=pathlib.Path, default=U.DATA.parent.parent / "arxiv_radar_archive")
    ap.add_argument("--journals", default="", help="comma list, e.g. NPB (default: all)")
    ap.add_argument("--main", action="store_true", help="write into the main repo (current months) instead of the archive")
    a = ap.parse_args()
    stores = [U.DATA / "papers", U.DATA / "other", a.archive.resolve() / "data" / "papers", a.archive.resolve() / "data" / "other"]
    cache = {}

    def load(m):
        if m not in cache:
            d = {}
            for st in stores:
                f = st / f"{m}.json"
                if f.exists():
                    for p in json.loads(f.read_text()):
                        d.setdefault(p["id"], p)
            cache[m] = d
            if len(cache) > 30:
                cache.pop(next(iter(cache)))
        return cache[m]

    def lookup(aid):
        aid = aid.split("v")[0] if "." in aid else aid
        if re.fullmatch(r"\d{4}\.\d{4,5}", aid) and 1 <= int(aid[2:4]) <= 12:  # new-style id YYMM.NNNNN -> month 20YY-MM (submission may fall in the month before)
            yymm = aid.split(".")[0]
            m = f"20{yymm[:2]}-{yymm[2:]}"
            for mm in (m, (dt.date(int(m[:4]), int(m[5:]), 1) - dt.timedelta(days=1)).strftime("%Y-%m")):
                p = load(mm).get(aid)
                if p:
                    return p
        return None

    out = U.DATA if a.main else a.archive.resolve() / "data"   # journal history lives in the archive repo (keeps the main repo small)
    js = [j for j in a.journals.split(",") if j] or None
    tag = (",".join(js) + ":") if js else ""
    prog_f = U.DATA / "cache" / "published_backfill.json"
    done = set(json.loads(prog_f.read_text())) if prog_f.exists() else set()
    for m in months(a.start, a.end):
        if tag + m in done:
            continue
        y, mo = int(m[:4]), int(m[5:])
        start, end = f"{m}-01", f"{m}-{calendar.monthrange(y, mo)[1]:02d}"
        U.log(f"== {m}")
        published.build(start, end, U.http_get, None, lookup, out, U.log, titles=False, replacements=False, journals=js)
        if not a.main:
            write_archive_index(out)
        done.add(tag + m)
        prog_f.parent.mkdir(parents=True, exist_ok=True)
        prog_f.write_text(json.dumps(sorted(done)))
    U.log("backfill done")


if __name__ == "__main__":
    main()
