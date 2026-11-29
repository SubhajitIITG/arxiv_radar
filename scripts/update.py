#!/usr/bin/env python3
"""
Daily updater for the arXiv flavor/EFT/neutrino/DM/baryogenesis tracker.

  python scripts/update.py                     # last 4 days (daily cron)
  python scripts/update.py --start 2026-09-01 --end 2026-11-28   # backfill
  python scripts/update.py --no-fetch --cite-months 0            # refresh all citations

Writes
  data/papers/YYYY-MM.json   relevant papers of that month
  data/index.json            month list + last-update info
  data/stats.json            per-month hot-topic statistics
"""
import argparse
import collections
import datetime as dt
import json
import math
import pathlib
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from classify import CATEGORIES, SUBTOPICS, classify, summarize  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
PAPERS = DATA / "papers"
ARXIV_API = "https://export.arxiv.org/api/query"
INSPIRE_API = "https://inspirehep.net/api/literature"
ARCHIVES = ["hep-ph", "hep-ex", "hep-lat"]
NS = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom",
      "os": "http://a9.com/-/spec/opensearch/1.1/"}
UA = "arxiv-hep-topic-tracker/1.0 (static GitHub Pages digest)"


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def http_get(url, tries=6):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            wait = min(5 * 2 ** i, 120)
            log(f"  ! {e} - retry in {wait}s")
            time.sleep(wait)
    raise RuntimeError(f"giving up on {url}")


# ----------------------------------------------------------------- arXiv
def clean(s):
    return re.sub(r"\s+", " ", (s or "")).strip()


def parse_entry(e):
    aid = e.find("a:id", NS).text.rsplit("/abs/", 1)[-1]
    aid = re.sub(r"v\d+$", "", aid)
    prim = e.find("arxiv:primary_category", NS)
    jr = e.find("arxiv:journal_ref", NS)
    doi = e.find("arxiv:doi", NS)
    com = e.find("arxiv:comment", NS)
    return {
        "id": aid,
        "title": clean(e.find("a:title", NS).text),
        "abstract": clean(e.find("a:summary", NS).text),
        "authors": [clean(a.find("a:name", NS).text) for a in e.findall("a:author", NS)],
        "date": e.find("a:published", NS).text[:10],
        "updated": e.find("a:updated", NS).text[:10],
        "primary": prim.get("term") if prim is not None else "",
        "cats": [c.get("term") for c in e.findall("a:category", NS)],
        "journal": clean(jr.text) if jr is not None else "",
        "doi": clean(doi.text) if doi is not None else "",
        "comment": clean(com.text) if com is not None else "",
    }


def fetch_range(start, end):
    q = "(" + " OR ".join(f"cat:{c}" for c in ARCHIVES) + ")" + \
        f" AND submittedDate:[{start:%Y%m%d}0000 TO {end:%Y%m%d}2359]"
    out, offset, page, empty_retries = [], 0, 400, 0
    while True:
        params = urllib.parse.urlencode({"search_query": q, "start": offset, "max_results": page,
                                         "sortBy": "submittedDate", "sortOrder": "ascending"})
        root = ET.fromstring(http_get(f"{ARXIV_API}?{params}"))
        total = int(root.find("os:totalResults", NS).text)
        entries = root.findall("a:entry", NS)
        if not entries and offset < total and empty_retries < 4:  # arXiv API hiccup
            empty_retries += 1
            time.sleep(10)
            continue
        empty_retries = 0
        out += [parse_entry(e) for e in entries]
        offset += len(entries)
        log(f"  {start}..{end}: {offset}/{total}")
        if not entries or offset >= total:
            break
        time.sleep(3.5)  # arXiv asks for >= 3 s between calls
    return out


def fetch(start, end):
    """Fetch in weekly chunks (keeps result sets small and robust)."""
    papers, d = {}, start
    while d <= end:
        e = min(d + dt.timedelta(days=6), end)
        for p in fetch_range(d, e):
            papers[p["id"]] = p
        d = e + dt.timedelta(days=1)
        time.sleep(3.5)
    return list(papers.values())


# ------------------------------------------------------------- storage
def month_file(m):
    return PAPERS / f"{m}.json"


def load_month(m):
    f = month_file(m)
    return {p["id"]: p for p in json.loads(f.read_text())} if f.exists() else {}


def save_month(m, papers):
    lst = sorted(papers.values(), key=lambda p: (p["date"], p["id"]), reverse=True)
    month_file(m).write_text(json.dumps(lst, ensure_ascii=False, separators=(",", ":")))


def enrich(p):
    cats, scores, subs = classify(p["title"], p["abstract"])
    if not cats:
        return None
    p["topics"] = cats
    p["scores"] = scores
    p["subtopics"] = subs
    p["summary"] = summarize(p["abstract"])
    return p


def merge(new_papers):
    by_month = collections.defaultdict(dict)
    for p in new_papers:
        p = enrich(p)
        if p:
            by_month[p["date"][:7]][p["id"]] = p
    for m, ps in by_month.items():
        old = load_month(m)
        for pid, p in ps.items():
            if pid in old:  # keep citation info gathered earlier
                for k in ("cites", "texkey", "inspire"):
                    if k in old[pid]:
                        p[k] = old[pid][k]
            old[pid] = p
        save_month(m, old)
        log(f"  {m}: +{len(ps)} relevant (now {len(old)})")


def reclassify_all():
    for f in sorted(PAPERS.glob("*.json")):
        m = f.stem
        ps = load_month(m)
        keep = {}
        for pid, p in ps.items():
            q = enrich(p)
            if q:
                keep[pid] = q
        save_month(m, keep)
        log(f"  reclassified {m}: {len(keep)}/{len(ps)} kept")


# ------------------------------------------------------------- INSPIRE
def refresh_citations(months):
    for m in months:
        ps = load_month(m)
        ids = list(ps)
        log(f"  INSPIRE {m}: {len(ids)} papers")
        for i in range(0, len(ids), 40):
            chunk = ids[i:i + 40]
            q = " or ".join(f"arxiv:{x}" for x in chunk)
            url = INSPIRE_API + "?" + urllib.parse.urlencode(
                {"q": q, "size": 100, "fields": "citation_count,texkeys,arxiv_eprints,control_number"})
            try:
                hits = json.loads(http_get(url, tries=4))["hits"]["hits"]
            except Exception as e:  # noqa: BLE001
                log(f"  ! INSPIRE failed: {e}")
                continue
            for h in hits:
                md = h["metadata"]
                for ep in md.get("arxiv_eprints", []):
                    pid = ep.get("value")
                    if pid in ps:
                        ps[pid]["cites"] = md.get("citation_count", 0)
                        if md.get("texkeys"):
                            ps[pid]["texkey"] = md["texkeys"][0]
                        ps[pid]["inspire"] = md.get("control_number")
            time.sleep(0.6)
        save_month(m, ps)


# --------------------------------------------------------------- stats
STOP = set("""a an the of and or in on for to with by from at as is are be been was were this that these those
we our us it its which can also using use used based new two three one show shows shown find found than such
their there here both into via within between while where when may not more most other some very well
paper work study results result model models theory data present presented analysis approach provide provides
however furthermore moreover thus therefore order case cases large small high low recent first second
different possible given due allow allows obtained obtain consider considered including standard sm physics
effect effects framework scenario scenarios significant current future upcoming parameter parameters space
discuss discussed propose proposed investigate investigated studied demonstrate respectively energy scale
scales mass masses term terms way leading lead one-loop next order main particular various several range
has have had reported report test whether under adopted open questions question negative positive values value motivate further derive derived world's largest smallest through only even still much many each how what why novel recently towards toward without across against along around above below
""".split())
GENERIC_PHRASES = {"dark matter", "cross section", "cross sections", "monte carlo", "upper limits", "upper limit",
                   "confidence level", "sensitive probe", "only through", "standard model", "new physics",
                   "magnetic field", "matrix elements", "early universe", "pair production", "strong coupling",
                   "symmetry breaking", "massive particle", "effective field", "field theory", "form factors",
                   "phase transition", "hadron collider", "lattice qcd", "good agreement", "excellent agreement",
                   "coupling constant", "experimental data", "quantum field", "black holes", "future experiments",
                   "upcoming experiments", "parameter space", "numerical simulations", "leading order",
                   "interacting massive", "weakly interacting", "gravitational waves", "neutrino masses"}
TOKEN = re.compile(r"[A-Za-z][A-Za-z0-9\-']+")


def ngrams(text):
    text = re.sub(r"\$[^$]*\$", " ", text)
    toks = [t.lower() for t in TOKEN.findall(text)]
    out = set()
    for n in (2, 3):
        for i in range(len(toks) - n + 1):
            g = toks[i:i + n]
            if g[0] in STOP or g[-1] in STOP or any(len(t) < 3 for t in g):
                continue
            if " ".join(g) in GENERIC_PHRASES:
                continue
            out.add(" ".join(g))
    return out


def build_stats():
    months = sorted(f.stem for f in PAPERS.glob("*.json"))
    stats, gram_hist = {}, {}
    sub_parent = {lab: cat for lab, cat, _ in SUBTOPICS}
    for m in months:
        ps = list(load_month(m).values())
        cat_c = collections.Counter(t for p in ps for t in p["topics"])
        sub_c = collections.Counter(s for p in ps for s in p["subtopics"])
        arch_c = collections.Counter(p["primary"] for p in ps)
        auth_c = collections.Counter(a for p in ps for a in p["authors"] if len(p["authors"]) <= 30)
        grams = collections.Counter(g for p in ps for g in ngrams(p["title"] + ". " + p["abstract"]))
        gram_hist[m] = (grams, len(ps))
        days = collections.Counter(p["date"] for p in ps)
        top_cited = sorted((p for p in ps if p.get("cites")), key=lambda p: -p["cites"])[:10]
        stats[m] = {
            "total": len(ps),
            "categories": dict(cat_c),
            "subtopics": [{"label": k, "cat": sub_parent.get(k, ""), "n": v} for k, v in sub_c.most_common()],
            "archives": dict(arch_c),
            "authors": auth_c.most_common(15),
            "days": dict(sorted(days.items())),
            "top_cited": [{"id": p["id"], "title": p["title"], "cites": p["cites"]} for p in top_cited],
        }
    # trending phrases: frequency this month vs mean of up to 3 previous months
    for i, m in enumerate(months):
        grams, n = gram_hist[m]
        prev = [gram_hist[x] for x in months[max(0, i - 3):i]]
        trend = []
        for g, c in grams.items():
            if c < 4 or g in GENERIC_PHRASES:
                continue
            frac = c / max(n, 1)
            if prev:
                base = sum(pg.get(g, 0) / max(pn, 1) for pg, pn in prev) / len(prev)
            else:
                base = 0.0
            lift = (frac + 0.002) / (base + 0.002)
            if prev and lift < 1.15:
                continue
            trend.append((math.sqrt(c) * (math.log(lift) if prev else 1.0) + 0.05 * c, g, c, round(lift, 2)))
        trend.sort(reverse=True)
        # drop phrases contained in a better-ranked phrase
        picked = []
        for _, g, c, lift in trend:
            if any(g in q or q in g for q, *_ in picked):
                continue
            picked.append((g, c, lift))
            if len(picked) == 30:
                break
        stats[m]["trending"] = [{"phrase": g, "n": c, "lift": lift} for g, c, lift in picked]
    (DATA / "stats.json").write_text(json.dumps(stats, ensure_ascii=False, separators=(",", ":")))
    return months, stats


def write_index(months, stats):
    latest = ""
    for m in reversed(months):
        if stats[m]["days"]:
            latest = max(stats[m]["days"])
            break
    idx = {
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "latest_day": latest,
        "months": [{"month": m, "total": stats[m]["total"]} for m in months],
        "categories": {k: v["name"] for k, v in CATEGORIES.items()},
        "subtopics": [{"label": lab, "cat": cat} for lab, cat, _ in SUBTOPICS],
    }
    (DATA / "index.json").write_text(json.dumps(idx, ensure_ascii=False, indent=1))


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", type=dt.date.fromisoformat)
    ap.add_argument("--end", type=dt.date.fromisoformat)
    ap.add_argument("--days", type=int, default=4, help="look-back window when --start not given")
    ap.add_argument("--no-fetch", action="store_true")
    ap.add_argument("--reclassify", action="store_true", help="re-run classifier on stored papers")
    ap.add_argument("--cite-months", type=int, default=3,
                    help="refresh INSPIRE citations for the last N months (0 = all, -1 = none)")
    a = ap.parse_args()
    PAPERS.mkdir(parents=True, exist_ok=True)

    if a.reclassify:
        reclassify_all()
    if not a.no_fetch:
        end = a.end or dt.datetime.now(dt.timezone.utc).date()
        start = a.start or end - dt.timedelta(days=a.days)
        log(f"Fetching arXiv {start} .. {end}")
        new = fetch(start, end)
        log(f"  {len(new)} papers fetched")
        merge(new)

    months = sorted(f.stem for f in PAPERS.glob("*.json"))
    if a.cite_months >= 0:
        sel = months if a.cite_months == 0 else months[-a.cite_months:]
        refresh_citations(sel)
    months, stats = build_stats()
    write_index(months, stats)
    log("done.")


if __name__ == "__main__":
    main()
