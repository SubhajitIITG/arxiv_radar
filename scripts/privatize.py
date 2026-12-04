#!/usr/bin/env python3
"""
Move everything personal out of the public data into the private repository.

  python scripts/privatize.py                       # main repo data (run after every update)
  python scripts/privatize.py --data ../arxiv_radar_archive/data   # the archive (one-off)

Personal = the "For you" match score, matched themes and followed authors of each paper, the profile
counts in stats.json, the profile block of index.json and citing.json ("Cited you").
The researcher directory (people.json) is public INSPIRE data and stays public; your watchlist is
private (private/people_watch.json, edited from the website).

Private outputs (in <private>/, i.e. arxiv_radar_library/private/):
  overlay/YYYY.json   {"themes": [...], "p": {paper id: [match, [theme idx], [followed authors]]}}
  stats_profile.json  {month: {"profile": {...}, "n_match": n}}
  citing.json

A paper whose record still carries a "match" key was (re)classified in this run: its overlay entry is
updated (or dropped when nothing matched) and the keys are removed from the public record. Records
already stripped are left alone, so their overlay entries survive.
Without a private directory the personal data is simply dropped from the public files.
"""
import argparse
import json
import pathlib
import shutil
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import my_profile  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
PERSONAL = ("match", "why", "watch")


def dump(f, obj):
    f.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")))


class Overlay:
    def __init__(self, pdir):
        self.dir = pdir / "overlay" if pdir else None
        self.years, self.dirty = {}, set()
        self.themes = [c[0] for c in my_profile.CLUSTERS]

    def year(self, y):
        if y not in self.years:
            f = self.dir / f"{y}.json" if self.dir else None
            d = json.loads(f.read_text()) if f and f.exists() else {"themes": self.themes, "p": {}}
            if d.get("themes") != self.themes:  # theme list changed: remap indices by label
                old = d.get("themes", [])
                for k, v in d["p"].items():
                    v[1] = [self.themes.index(old[i]) for i in v[1] if i < len(old) and old[i] in self.themes]
                d["themes"] = self.themes
            self.years[y] = d
        return self.years[y]

    def take(self, p):
        """Record and strip the personal fields of a freshly classified paper. Returns True if changed."""
        if not any(k in p for k in PERSONAL):
            return False
        m, why, watch = p.pop("match", 0) or 0, p.pop("why", []) or [], p.pop("watch", []) or []
        y = (p.get("date") or "0000")[:4]
        d = self.year(y)
        if m > 0 or watch:
            d["p"][p["id"]] = [m, [self.themes.index(w) for w in why if w in self.themes], watch]
        else:
            d["p"].pop(p["id"], None)
        self.dirty.add(y)
        return True

    def save(self):
        if not self.dir:
            return
        self.dir.mkdir(parents=True, exist_ok=True)
        for y in sorted(self.dirty):
            dump(self.dir / f"{y}.json", self.years[y])


def process_store(d, ov):
    n = 0
    for f in sorted(d.glob("*.json")) if d.exists() else []:
        lst = json.loads(f.read_text())
        changed = False
        for p in lst:
            changed |= ov.take(p)
        if changed:
            dump(f, lst)
            n += 1
    return n


def strip_index_rows(d):
    for f in sorted(d.glob("*.json")) if d.exists() else []:
        rows = json.loads(f.read_text())
        if any(len(r) > 6 and r[6] for r in rows):
            for r in rows:
                if len(r) > 6:
                    r[6] = 0
            dump(f, rows)


def profile_stats(papers_dir, ov):
    """Per month (papers in the research areas): matched-theme counts and number of "for you" papers."""
    out = {}
    thr = my_profile.MATCH_THRESHOLD
    for f in sorted(papers_dir.glob("*.json")) if papers_dir.exists() else []:
        prof, n = {}, 0
        for p in json.loads(f.read_text()):
            e = ov.year((p.get("date") or "0000")[:4])["p"].get(p["id"])
            if not e:
                continue
            for i in e[1]:
                t = ov.themes[i]
                prof[t] = prof.get(t, 0) + 1
            n += e[0] >= thr
        out[f.stem] = {"profile": prof, "n_match": n}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=pathlib.Path, default=ROOT / "data")
    a = ap.parse_args()
    data = a.data.resolve()
    pdir = my_profile.PRIVATE_DIR
    ov = Overlay(pdir)
    for store in ("papers", "other", "published", "replaced"):
        n = process_store(data / store, ov)
        if n:
            print(f"  {store}: {n} files stripped")
    ov.save()
    strip_index_rows(data / "index")
    strip_index_rows(data / "index_other")

    sf = data / "stats.json"
    if sf.exists():  # profile counts are recomputed privately from the overlay; drop them from the public stats
        st = json.loads(sf.read_text())
        if any(isinstance(v, dict) and ("profile" in v or "n_match" in v) for v in st.values()):
            for v in st.values():
                if isinstance(v, dict):
                    v.pop("profile", None)
                    v.pop("n_match", None)
            dump(sf, st)
    if pdir:
        pf = pdir / "stats_profile.json"
        old = json.loads(pf.read_text()) if pf.exists() else {}
        old.update(profile_stats(data / "papers", ov))
        dump(pf, old)
    xf = data / "index.json"
    if xf.exists():
        ix = json.loads(xf.read_text())
        if "profile" in ix:
            ix.pop("profile")
            xf.write_text(json.dumps(ix, ensure_ascii=False, indent=1))
    for name in ("citing.json",):
        f = data / name
        if f.exists():
            if pdir:
                shutil.copyfile(f, pdir / name)
            f.unlink()
    print(f"privatize: done ({'private dir ' + str(pdir) if pdir else 'no private dir: personal data dropped'})")


if __name__ == "__main__":
    main()
