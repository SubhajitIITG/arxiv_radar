#!/usr/bin/env python3
"""
Journal reference for every stored paper: arXiv's own journal_ref/doi, or, when the authors never
updated arXiv, the match found by the journal tracker (data/published, main repo and archive).

  python scripts/journals.py                                    # main repo
  python scripts/journals.py --data ../arxiv_radar_archive/data --extra ../arxiv_radar/data

Adds "jref" (journal reference text) and fills a missing "doi"; arXiv's own "journal" field is kept.
"""
import argparse
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent


def pub_map(dirs):
    m = {}
    for d in dirs:
        for f in sorted((d / "published").glob("*.json")) if (d / "published").exists() else []:
            for x in json.loads(f.read_text()):
                a = x.get("arxiv")
                if a and x.get("jref"):
                    m[a] = (x["jref"], x.get("doi", ""))
    return m


def enrich(data, m):
    n = 0
    for store in ("papers", "other"):
        for f in sorted((data / store).glob("*.json")) if (data / store).exists() else []:
            lst = json.loads(f.read_text())
            ch = False
            for p in lst:
                hit = m.get(p["id"])
                if hit and not p.get("journal") and p.get("jref") != hit[0]:
                    p["jref"] = hit[0]
                    ch = True
                    n += 1
                if hit and hit[1] and not p.get("doi"):
                    p["doi"] = hit[1]
                    ch = True
            if ch:
                f.write_text(json.dumps(lst, ensure_ascii=False, separators=(",", ":")))
    return n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=pathlib.Path, default=ROOT / "data")
    ap.add_argument("--extra", type=pathlib.Path, action="append", default=[], help="more data dirs whose published/ to use")
    a = ap.parse_args()
    m = pub_map([a.data.resolve(), *[x.resolve() for x in a.extra]])
    print(f"journals: {enrich(a.data.resolve(), m)} papers got a journal reference ({len(m)} known matches)")


if __name__ == "__main__":
    main()
