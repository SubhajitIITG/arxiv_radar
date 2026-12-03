#!/usr/bin/env python3
"""
Re-classify every stored paper across both repositories after the research areas change,
moving papers between "in the research areas" and "Full arXiv" as needed.

  python scripts/reprocess.py --archive ../arxiv_radar_archive

Routing (same as the normal pipeline):
  in areas, from SPLIT (2016-01) on   -> main/data/papers
  in areas, before SPLIT              -> archive/data/papers
  other, from MAIN_OTHER (2026-06) on -> main/data/other
  other, before MAIN_OTHER            -> archive/data/other
Citation info already gathered is kept.
"""
import argparse
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import update as U  # noqa: E402

SPLIT = "2016-01"
MAIN_OTHER = "2026-06"
KEEP = ("cites", "texkey", "inspire", "jref")
LITE_DROP = ("scores", "why", "watch", "subtopics")


def load(d, m):
    f = d / f"{m}.json"
    return {p["id"]: p for p in json.loads(f.read_text())} if f.exists() else {}


def save(d, m, papers):
    d.mkdir(parents=True, exist_ok=True)
    f = d / f"{m}.json"
    if not papers and not f.exists():
        return
    lst = sorted(papers.values(), key=lambda p: (p["date"], p["id"]), reverse=True)
    f.write_text(json.dumps(lst, ensure_ascii=False, separators=(",", ":")))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--archive", required=True, type=pathlib.Path)
    a = ap.parse_args()
    main_d, arch_d = U.DATA, a.archive.resolve() / "data"
    dirs = {"mp": main_d / "papers", "mo": main_d / "other", "ap": arch_d / "papers", "ao": arch_d / "other"}
    months = sorted({f.stem for d in dirs.values() for f in d.glob("*.json")})
    totals = {k: 0 for k in dirs}
    for m in months:
        allp = {}
        for k in ("ao", "mo", "ap", "mp"):  # later stores win (they carry citation info)
            for pid, p in load(dirs[k], m).items():
                prev = allp.get(pid, {})
                for kk in KEEP:
                    if kk in prev and kk not in p:
                        p[kk] = prev[kk]
                allp[pid] = p
        out = {k: {} for k in dirs}
        for pid, p in allp.items():
            p, ok = U.enrich(p)
            if ok:
                out["mp" if m >= SPLIT else "ap"][pid] = p
            else:
                for kk in LITE_DROP:
                    if not p.get(kk):
                        p.pop(kk, None)
                out["mo" if m >= MAIN_OTHER else "ao"][pid] = p
        for k in dirs:
            save(dirs[k], m, out[k])
            totals[k] += len(out[k])
        U.log(f"  {m}: main {len(out['mp'])}/{len(out['mo'])}  archive {len(out['ap'])}/{len(out['ao'])}")
    U.log(f"done: {totals}")


if __name__ == "__main__":
    main()
