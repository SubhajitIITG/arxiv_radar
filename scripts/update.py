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
from classify import CATEGORIES, PROFILE, SHORT, short_tags, SUBTOPICS, MATCH_THRESHOLD, classify, profile_match, summarize  # noqa: E402
import my_profile  # noqa: E402
import published  # noqa: E402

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


ET_ZONE = None


def listing_date(ts=None, date=None):
    """arXiv announcement ("listing") day of a submission: the deadline is 14:00 US Eastern on weekdays;
    papers before it appear in the next weekday's list (Friday's in Monday's). On an arXiv holiday there
    is no deadline, so that day's papers wait for the next one (the listing dated the holiday itself still
    exists). Without a timestamp the submission day is assumed to be before the deadline."""
    global ET_ZONE
    if ts:
        if ET_ZONE is None:
            from zoneinfo import ZoneInfo
            ET_ZONE = ZoneInfo("America/New_York")
        t = dt.datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(ET_ZONE)
        d, before = t.date(), t.hour < 14
    else:
        d, before = dt.date.fromisoformat(date), True
    no_deadline = lambda x: x.weekday() >= 5 or x.isoformat() in ARXIV_HOLIDAYS or _thanksgiving(x)
    if not before or no_deadline(d):  # after the deadline, at the weekend or on a holiday: next deadline
        d += dt.timedelta(days=1)
        while no_deadline(d):
            d += dt.timedelta(days=1)
    d += dt.timedelta(days=1)  # announced that evening, in the list dated the next weekday
    while d.weekday() >= 5:
        d += dt.timedelta(days=1)
    return d.isoformat()


# arXiv holidays (no submission deadline, no announcement that evening), from
# https://info.arxiv.org/help/availability.html . Thanksgiving is computed; add each new year's list here.
ARXIV_HOLIDAYS = {
    "2025-12-25", "2026-01-01", "2026-01-19", "2026-06-19", "2026-07-03", "2026-09-07", "2026-10-12", "2026-11-11", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-10-11", "2027-11-11",
    "2027-12-24", "2027-12-31",
}


def _thanksgiving(d):
    """US Thanksgiving (4th Thursday of November) is always an arXiv holiday."""
    if d.month != 11 or d.weekday() != 3:
        return False
    first_thu = 1 + (3 - dt.date(d.year, 11, 1).weekday()) % 7
    return d.day == first_thu + 21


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
        "ts": e.find("a:published", NS).text,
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


CHUNK_DAYS = 7


def fetch(start, end):
    """Fetch in chunks of CHUNK_DAYS (weekly by default; larger for backfills)."""
    papers, d = {}, start
    while d <= end:
        e = min(d + dt.timedelta(days=CHUNK_DAYS - 1), end)
        for p in fetch_range(d, e):
            papers[p["id"]] = p
        d = e + dt.timedelta(days=1)
        time.sleep(3.5)
    return list(papers.values())


# ------------------------------------------------------------- replacements
REPLACED = DATA / "replaced"   # revised versions (arXiv "Replacements"), by the day of the new version
REPLACED_KEEP_MONTHS = 6


def fetch_replaced(start, end):
    """Papers in hep-ph/ex/lat with a new version between start and end (first submitted earlier)."""
    q = "(" + " OR ".join(f"cat:{c}" for c in ARCHIVES) + ")" + \
        f" AND lastUpdatedDate:[{start:%Y%m%d}0000 TO {end:%Y%m%d}2359]"
    out, offset = [], 0
    while True:
        params = urllib.parse.urlencode({"search_query": q, "start": offset, "max_results": 400,
                                         "sortBy": "lastUpdatedDate", "sortOrder": "ascending"})
        root = ET.fromstring(http_get(f"{ARXIV_API}?{params}"))
        total = int(root.find("os:totalResults", NS).text)
        entries = root.findall("a:entry", NS)
        for e in entries:
            p = parse_entry(e)
            v = re.search(r"v(\d+)$", e.find("a:id", NS).text)
            if p["updated"] > p["date"] and v and int(v.group(1)) > 1:
                p["version"] = int(v.group(1))
                out.append(p)
        offset += len(entries)
        log(f"  replacements {start}..{end}: {offset}/{total}")
        if not entries or offset >= total:
            break
        time.sleep(3.5)
    return out


FRESH = ("title", "abstract", "authors", "primary", "cats", "journal", "doi", "comment", "updated", "version")


def refresh_stored(new_versions):
    """A new arXiv version replaces the stored title, abstract, authors and categories, then the paper is
    re-tagged (and moved between the area and 'other' stores if that changed). The first-version date,
    listing day and citation data are kept. Returns how many stored papers were refreshed."""
    by_m = collections.defaultdict(list)
    for p in new_versions:
        by_m[p["date"][:7]].append(p)
    n = 0
    for m, lst in by_m.items():
        rel, oth = load_month(m), load_month(m, OTHER)
        touched = False
        for p in lst:
            old = rel.get(p["id"]) or oth.get(p["id"])
            if not old or (old.get("version") or 1) >= (p.get("version") or 1):
                continue
            q = dict(old)
            q.update({k: p[k] for k in FRESH if k in p})
            q, ok = enrich(q)
            rel.pop(p["id"], None); oth.pop(p["id"], None)
            (rel if ok else oth)[p["id"]] = q
            n += 1; touched = True
        if touched:
            save_month(m, rel)
            save_month(m, oth, OTHER)
    return n


def update_replaced(start, end):
    """Store replacements by month of the new version (lite records: no abstract), keeping the last few months."""
    try:
        new = fetch_replaced(start, end)
    except Exception as e:  # noqa: BLE001 - never let this break the daily run
        log(f"  ! replacements failed: {e}")
        return
    try:
        log(f"  {refresh_stored([dict(p) for p in new])} stored papers refreshed from their new versions")
    except Exception as e:  # noqa: BLE001
        log(f"  ! refreshing stored papers failed: {e}")
    REPLACED.mkdir(parents=True, exist_ok=True)
    by_m = collections.defaultdict(list)
    for p in new:
        p, _ = enrich(p)
        for k in ("abstract", "scores", "why", "watch", "comment"):
            p.pop(k, None)
        by_m[p["updated"][:7]].append(p)
    for m, lst in by_m.items():
        f = REPLACED / f"{m}.json"
        old = {(x["id"], x["updated"]): x for x in (json.loads(f.read_text()) if f.exists() else [])}
        for x in lst:
            old[(x["id"], x["updated"])] = x
        f.write_text(json.dumps(sorted(old.values(), key=lambda x: (x["updated"], x["id"])), ensure_ascii=False, separators=(",", ":")))
    files = sorted(REPLACED.glob("*.json"))
    for f in files[:-REPLACED_KEEP_MONTHS]:
        f.unlink()
    log(f"  {len(new)} replacements stored")


# ------------------------------------------------------------- storage
OTHER = DATA / "other"   # papers outside the research areas ("Full arXiv" view)


def month_file(m, store=None):
    return (store or PAPERS) / f"{m}.json"


def load_month(m, store=None):
    f = month_file(m, store)
    return {p["id"]: p for p in json.loads(f.read_text())} if f.exists() else {}


def save_month(m, papers, store=None):
    (store or PAPERS).mkdir(parents=True, exist_ok=True)
    lst = sorted(papers.values(), key=lambda p: (p["date"], p["id"]), reverse=True)
    month_file(m, store).write_text(json.dumps(lst, ensure_ascii=False, separators=(",", ":")))


def enrich(p):
    """Classify a paper. Returns (paper, relevant)."""
    cats, scores, subs = classify(p["title"], p["abstract"], p.get("authors") or [], p.get("comment", ""))
    match, why, watch = profile_match(p["title"], p["abstract"], p["authors"])
    relevant = bool(cats) or match >= MATCH_THRESHOLD or bool(watch)
    if not cats:
        cats, scores = ["other"], {"other": 0}
    p.update(match=match, why=why, watch=watch, topics=cats, scores=scores, subtopics=subs,
             summary=summarize(p["abstract"]))
    p["tags"] = short_tags(p)
    return p, relevant


KEEP_OTHER = True


def merge(new_papers):
    rel, oth = collections.defaultdict(dict), collections.defaultdict(dict)
    for p in new_papers:
        p, ok = enrich(p)
        p["listed"] = listing_date(p.get("ts"), p["date"])
        (rel if ok else oth)[p["date"][:7]][p["id"]] = p
    for m in sorted(set(rel) | set(oth)):
        old, old_o = load_month(m), load_month(m, OTHER)
        for pid, p in rel[m].items():
            prev = old.get(pid) or old_o.get(pid) or {}
            for k in ("cites", "texkey", "inspire", "jref"):  # keep citation info and journal match gathered earlier
                if k in prev:
                    p[k] = prev[k]
            old[pid] = p
            old_o.pop(pid, None)
        if KEEP_OTHER:
            for pid, p in oth[m].items():
                if pid not in old:
                    old_o[pid] = p
        save_month(m, old)
        if old_o or KEEP_OTHER:
            save_month(m, old_o, OTHER)
        log(f"  {m}: +{len(rel[m])} relevant, +{len(oth[m])} other (now {len(old)} / {len(old_o)})")


def reclassify_all():
    months = sorted({f.stem for f in PAPERS.glob("*.json")} | {f.stem for f in OTHER.glob("*.json")})
    for m in months:
        allp = {**load_month(m, OTHER), **load_month(m)}
        keep, other = {}, {}
        for pid, p in allp.items():
            q, ok = enrich(p)
            (keep if ok else other)[pid] = q
        save_month(m, keep)
        if other or month_file(m, OTHER).exists():
            save_month(m, other, OTHER)
        log(f"  reclassified {m}: {len(keep)} relevant, {len(other)} other")


# ------------------------------------------------------------- exact listing days
# arXiv's "recent" pages show the last five listings under their own date headings, and the "new" page
# the latest one (it is updated first). Those dates are used as they are; listing_date() is only the fallback for papers that have left the recent pages.
LISTED_CACHE = DATA / "cache" / "listed.json"
_H3 = re.compile(r"<h3>\s*\w{3},\s*(\d{1,2})\s+(\w{3})\s+(\d{4})")
_ABS = re.compile(r'href\s*=\s*"/abs/([^"]+)"')


def parse_recent(html):
    """{arXiv id: 'YYYY-MM-DD'} from an arxiv.org/list/<cat>/recent page."""
    out, day = {}, None
    for m in re.finditer(_H3.pattern + "|" + _ABS.pattern, html):
        if m.group(1):
            day = dt.datetime.strptime(f"{m.group(1)} {m.group(2)} {m.group(3)}", "%d %b %Y").date().isoformat()
        elif day:
            aid = re.sub(r"v\d+$", "", m.group(4))
            out[aid] = min(out.get(aid, day), day)
    return out


def parse_new(html):
    """{arXiv id: 'YYYY-MM-DD'} for the new submissions and cross-lists on an arxiv.org/list/<cat>/new page."""
    m = re.search(r"new listings for \w+,\s*(\d{1,2})\s+(\w+)\s+(\d{4})", html)
    if not m:
        return {}
    day = dt.datetime.strptime(" ".join(m.groups()), "%d %B %Y").date().isoformat()
    body = html[m.end():].split("Replacement submissions")[0]
    return {re.sub(r"v\d+$", "", a): day for a in _ABS.findall(body)}


def exact_listings():
    """Merge today's recent pages into the cache of exact listing days (kept for 120 days)."""
    known = json.loads(LISTED_CACHE.read_text()) if LISTED_CACHE.exists() else {}
    for cat, page, parse in [(c, p, f) for c in ARCHIVES for p, f in (("recent?skip=0&show=2000", parse_recent), ("new?skip=0&show=2000", parse_new))]:
        try:
            req = urllib.request.Request(f"https://arxiv.org/list/{cat}/{page}", headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                got = parse(r.read().decode("utf-8", "replace"))
            log(f"  arXiv {cat} {page.split('?')[0]} listings: {len(got)} papers on {len(set(got.values()))} days")
            for aid, d in got.items():
                known[aid] = min(known.get(aid, d), d)
        except Exception as e:  # noqa: BLE001 - fall back to the computed day
            log(f"  ! could not read arXiv {cat} recent listings: {e}")
        time.sleep(3)
    cut = (dt.date.today() - dt.timedelta(days=120)).isoformat()
    known = {k: v for k, v in known.items() if v >= cut}
    LISTED_CACHE.parent.mkdir(parents=True, exist_ok=True)
    LISTED_CACHE.write_text(json.dumps(dict(sorted(known.items())), separators=(",", ":")))
    return known


# arXiv's catchup page for a day lists exactly the papers announced that day, so listing days stay exact
# after a paper has left the recent pages. Each weekday of the last CATCHUP_DAYS is read once.
CATCHUP_DAYS = 90
CATCHUP_DONE = DATA / "cache" / "catchup_days.json"
_MONTHS = {m: i for i, m in enumerate("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(), 1)}


def parse_catchup(html):
    """('YYYY-MM-DD', [new and cross-listed ids]) from an arxiv.org/catchup/<cat>/<day> page; replacements are left out."""
    h = re.search(r"<h1>[^<]*?(\d{1,2}) (\w{3}) (\d{4})\s*</h1>", html)
    day = f"{h.group(3)}-{_MONTHS[h.group(2)]:02d}-{int(h.group(1)):02d}" if h else ""
    body = re.split(r"<h3>\s*Replacement", html)[0]
    ids = []
    for aid in re.findall(r"arXiv:(\d{4}\.\d{4,5})", body):
        if aid not in ids:
            ids.append(aid)
    return day, ids


def catchup_days(today, n, done):
    """Weekdays of the last n days, newest first, not read yet; today comes from the recent page."""
    out = []
    for k in range(1, n + 1):
        d = today - dt.timedelta(days=k)
        if d.weekday() < 5 and d.isoformat() not in done:
            out.append(d.isoformat())
    return out


def catchup_listings(known):
    """Add listing days from catchup pages for days not read before (all three archives must succeed for a day to count as done)."""
    done = set(json.loads(CATCHUP_DONE.read_text())) if CATCHUP_DONE.exists() else set()
    today = dt.datetime.now(dt.timezone.utc).date()
    days = catchup_days(today, CATCHUP_DAYS, done)
    added = 0
    for day in days:
        ok = True
        for cat in ARCHIVES:
            try:
                req = urllib.request.Request(f"https://arxiv.org/catchup/{cat}/{day}", headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=60) as r:
                    got_day, ids = parse_catchup(r.read().decode("utf-8", "replace"))
                if got_day != day:
                    ok = False
                    continue
                for aid in ids:
                    if aid not in known or known[aid] > day:
                        known[aid] = day
                        added += 1
            except Exception as e:  # noqa: BLE001 - try this day again next run
                log(f"  ! could not read arXiv {cat} catchup {day}: {e}")
                ok = False
            time.sleep(3)
        if ok:
            done.add(day)
    cut = (today - dt.timedelta(days=CATCHUP_DAYS + 7)).isoformat()
    CATCHUP_DONE.parent.mkdir(parents=True, exist_ok=True)
    CATCHUP_DONE.write_text(json.dumps(sorted(d for d in done if d >= cut)))
    if days:
        log(f"  arXiv catchup pages: {len(days)} days read, {added} listing days added")
    LISTED_CACHE.write_text(json.dumps(dict(sorted(known.items())), separators=(",", ":")))
    return known


def missing_listed(known):
    """Ids on arXiv's listing pages that neither store has: held over a holiday, kept in moderation, or
    cross-listed after the look-back window of the date query."""
    have = set()
    for m in sorted({f"20{k[:2]}-{k[2:4]}" for k in known if re.match(r"\d{4}\.", k)}):
        have |= set(load_month(m)) | set(load_month(m, OTHER))
    return sorted(k for k in known if k not in have)


def parse_ids(arg):
    """arXiv ids from a comma/space separated list or from a file of ids (prefix and version dropped)."""
    text = arg
    if not re.search(r"\d{4}\.\d{4,5}", arg[:40]) or (len(arg) < 255 and pathlib.Path(arg).is_file()):
        text = pathlib.Path(arg).read_text()
    return re.findall(r"(?<![\d.])(\d{4}\.\d{4,5})(?:v\d+)?", text)


def fetch_ids(ids):
    """Papers by arXiv id (id_list queries of up to 100 ids)."""
    out = []
    for i in range(0, len(ids), 100):
        chunk = ids[i:i + 100]
        params = urllib.parse.urlencode({"id_list": ",".join(chunk), "max_results": len(chunk)})
        root = ET.fromstring(http_get(f"{ARXIV_API}?{params}"))
        out += [parse_entry(e) for e in root.findall("a:entry", NS) if e.find("a:title", NS) is not None]
        time.sleep(3.5)
    return out


def apply_listings(known):
    """Set p['listed'] to arXiv's own listing day wherever it is known."""
    months = sorted({v[:7] for v in known.values()} | {f"20{k[:2]}-{k[2:4]}" for k in known if re.match(r"\d{4}\.", k)})
    prev = {(dt.date.fromisoformat(m + "-01") - dt.timedelta(days=1)).strftime("%Y-%m") for m in months}
    for m in sorted(set(months) | prev):
        for store in (PAPERS, OTHER):
            ps = load_month(m, store)
            hit = [p for p in ps.values() if p["id"] in known and p.get("listed") != known[p["id"]]]
            for p in hit:
                p["listed"] = known[p["id"]]
            if hit:
                save_month(m, ps, store)
                log(f"  {m}{' (other)' if store is OTHER else ''}: {len(hit)} listing days corrected from arXiv")


# ------------------------------------------------------------- INSPIRE
def refresh_citations(months, only_missing=False):
    for m in months:
        ps = load_month(m)
        ids = [i for i, p in ps.items() if not only_missing or "cites" not in p]
        if not ids:
            continue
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


def _inspire(q, fields, size=250):
    url = INSPIRE_API + "?" + urllib.parse.urlencode({"q": q, "size": size, "sort": "mostrecent", "fields": fields})
    return json.loads(http_get(url, tries=4))["hits"]["hits"]


def refresh_citing():
    """Papers from the last CITING_DAYS days citing the group's papers (INSPIRE)."""
    since = (dt.date.today() - dt.timedelta(days=my_profile.CITING_DAYS)).isoformat()
    tracked = {}  # recid -> (arxiv id, title)
    queries = [f"a {bai}" for bai in getattr(my_profile, "INSPIRE_AUTHORS", [])]
    extra = set(my_profile.TRACKED_PAPERS)
    group = {a.lower() for a in my_profile.GROUP_AUTHORS}
    for f in recent_files():  # brand-new group papers not yet linked on INSPIRE
        extra |= {p["id"] for p in json.loads(f.read_text()) if any(a.lower() in group for a in p["authors"])}
    extra = sorted(extra)
    queries += [" or ".join(f"arxiv:{x}" for x in extra[i:i + 40]) for i in range(0, len(extra), 40)]
    for q in queries:
        try:
            for h in _inspire(q, "control_number,arxiv_eprints,titles"):
                md = h["metadata"]
                tracked[md["control_number"]] = ((md.get("arxiv_eprints") or [{}])[0].get("value", ""), md["titles"][0]["title"])
        except Exception as e:  # noqa: BLE001
            log(f"  ! INSPIRE lookup failed ({q[:40]}): {e}")
        time.sleep(0.6)
    rids = sorted(tracked)
    citing = {}
    for i in range(0, len(rids), 30):
        chunk = rids[i:i + 30]
        q = "(" + " or ".join(f"refersto:recid:{r}" for r in chunk) + f") and de >= {since}"
        try:
            hits = _inspire(q, "control_number,arxiv_eprints,titles,authors.full_name,earliest_date,citation_count,references.record")
        except Exception as e:  # noqa: BLE001
            log(f"  ! INSPIRE citing query failed: {e}")
            continue
        cs = set(chunk)
        for h in hits:
            md = h["metadata"]
            refs = {int(r["record"]["$ref"].rsplit("/", 1)[-1]) for r in md.get("references", []) if "record" in r}
            hit = sorted(refs & cs)
            c = citing.setdefault(md["control_number"], {
                "id": (md.get("arxiv_eprints") or [{}])[0].get("value", ""),
                "inspire": md["control_number"],
                "title": md["titles"][0]["title"],
                "authors": [a["full_name"] for a in md.get("authors", [])[:8]],
                "n_authors": len(md.get("authors", [])),
                "date": md.get("earliest_date", ""),
                "cites": md.get("citation_count", 0),
                "refers": [],
            })
            for r in hit:
                aid = tracked[r][0] or str(r)
                if aid not in c["refers"]:
                    c["refers"].append(aid)
        time.sleep(0.6)

    def is_self(c):
        names = {" ".join(reversed([x.strip() for x in a.split(",", 1)])).lower() for a in c["authors"]}
        return bool(names & group)
    out = sorted(citing.values(), key=lambda c: c["date"], reverse=True)
    for c in out:
        c["self"] = is_self(c)
    titles = {aid or str(r): t for r, (aid, t) in tracked.items()}
    (DATA / "citing.json").write_text(json.dumps({
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d"),
        "since": since, "n_tracked": len(tracked), "titles": titles, "papers": out},
        ensure_ascii=False, separators=(",", ":")))
    log(f"  citing: {len(out)} papers cite {len(tracked)} tracked papers since {since}")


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
        cat_c = collections.Counter(t for p in ps for t in p["topics"] if t != "other")
        prof_c = collections.Counter(w for p in ps for w in p.get("why", []))
        n_match = sum(1 for p in ps if p.get("match", 0) >= MATCH_THRESHOLD)
        sub_c = collections.Counter(s for p in ps for s in p["subtopics"])
        arch_c = collections.Counter(p["primary"] for p in ps)
        auth_c = collections.Counter(a for p in ps for a in p["authors"] if len(p["authors"]) <= 30)
        grams = collections.Counter(g for p in ps for g in ngrams(p["title"] + ". " + p["abstract"]))
        gram_hist[m] = (grams, len(ps))
        days = collections.Counter(p["date"] for p in ps)
        listed = collections.Counter(p.get("listed") or listing_date(p.get("ts"), p["date"]) for p in ps)
        of = OTHER / f"{m}.json"
        ops = json.loads(of.read_text()) if of.exists() else []
        other_days = collections.Counter(p["date"] for p in ops)
        other_listed = collections.Counter(p.get("listed") or listing_date(p.get("ts"), p["date"]) for p in ops)
        top_cited = sorted((p for p in ps if p.get("cites")), key=lambda p: -p["cites"])[:10]
        stats[m] = {
            "total": len(ps),
            "profile": dict(prof_c),
            "n_match": n_match,
            "categories": dict(cat_c),
            "subtopics": [{"label": k, "cat": sub_parent.get(k, ""), "n": v} for k, v in sub_c.most_common()],
            "archives": dict(arch_c),
            "authors": auth_c.most_common(15),
            "days": dict(sorted(days.items())),
            "other_days": dict(sorted(other_days.items())),
            "listed": dict(sorted(listed.items())),          # papers per arXiv listing day (as on arxiv.org/list/.../new)
            "other_listed": dict(sorted(other_listed.items())),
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


def write_year_index():
    """data/index/YYYY.json: compact records for fast long-range search in the app."""
    idx_dir = DATA / "index"
    idx_dir.mkdir(exist_ok=True)
    years = collections.defaultdict(list)
    for f in sorted(PAPERS.glob("*.json")):
        for p in json.loads(f.read_text()):
            years[p["date"][:4]].append([p["id"], p["date"], p["title"], ", ".join(p["authors"][:3]) + (" et al." if len(p["authors"]) > 3 else ""),
                                         p["topics"], p.get("tags", []), p.get("match", 0), p.get("cites", 0), p.get("primary", ""), p.get("subtopics", []),
                                         "; ".join(p["authors"][:30]) if len(p["authors"]) > 3 else "",
                                         p.get("journal") or p.get("jref", ""), p.get("doi", "")])
    for y, rows in years.items():
        rows.sort(key=lambda r: r[1], reverse=True)
        (idx_dir / f"{y}.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
    return sorted(years)


def write_other_index():
    """data/index_other/YYYY.json: compact records of the Full-arXiv store, for long-range full searches."""
    d = DATA / "index_other"
    d.mkdir(exist_ok=True)
    years = collections.defaultdict(list)
    for f in sorted(OTHER.glob("*.json")):
        for p in json.loads(f.read_text()):
            years[p["date"][:4]].append([p["id"], p["date"], p["title"], ", ".join(p["authors"][:3]) + (" et al." if len(p["authors"]) > 3 else ""),
                                         p.get("topics", ["other"]), p.get("tags", []), p.get("match", 0), 0, p.get("primary", ""), p.get("subtopics", [])])
    for y, rows in years.items():
        rows.sort(key=lambda r: r[1], reverse=True)
        (d / f"{y}.json").write_text(json.dumps(rows, ensure_ascii=False, separators=(",", ":")))
    return sorted(years)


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
        "published": published_index(),
        "years": write_year_index(),
        "other_years": write_other_index(),
        "replaced": sorted(f.stem for f in REPLACED.glob("*.json")) if REPLACED.exists() else [],
        "subtopics": [{"label": lab, "cat": cat, "short": SHORT.get(lab, lab)} for lab, cat, _ in SUBTOPICS],
        "profile": {"clusters": [lab for lab, _, _ in PROFILE], "threshold": MATCH_THRESHOLD,
                    "watch": my_profile.WATCH_AUTHORS},
    }
    (DATA / "index.json").write_text(json.dumps(idx, ensure_ascii=False, indent=1))


# ----------------------------------------------------------- published
def recent_files(n=24):
    return sorted(PAPERS.glob("*.json"))[-n:]


def update_published(start, end):
    idx = {}
    for f in recent_files():
        for p in json.loads(f.read_text()):
            idx[p["id"]] = p

    def fetch_xml(q, off):
        params = urllib.parse.urlencode({"search_query": q, "start": off, "max_results": 400,
                                         "sortBy": "lastUpdatedDate", "sortOrder": "descending"})
        return http_get(f"{ARXIV_API}?{params}")

    published.build(start.isoformat(), end.isoformat(), http_get, fetch_xml, idx.get, DATA, log)


def published_index():
    out = []
    for m in published.months_available(DATA):
        lst = json.loads((DATA / "published" / f"{m}.json").read_text())
        c = collections.Counter(x["pub"] for x in lst)
        out.append({"month": m, "total": len(lst), "journals": dict(c)})
    return out


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", type=dt.date.fromisoformat)
    ap.add_argument("--end", type=dt.date.fromisoformat)
    ap.add_argument("--days", type=int, default=4, help="look-back window when --start not given")
    ap.add_argument("--no-fetch", action="store_true")
    ap.add_argument("--ids", help="backfill these arXiv ids (comma/space separated, or a file of ids)")
    ap.add_argument("--no-published", action="store_true", help="skip the journal tracker")
    ap.add_argument("--no-other", action="store_true", help="backfill mode: do not keep papers outside the research areas")
    ap.add_argument("--chunk-days", type=int, default=7, help="arXiv query window per request batch")
    ap.add_argument("--pub-start", type=dt.date.fromisoformat, help="backfill start for the journal tracker")
    ap.add_argument("--pub-end", type=dt.date.fromisoformat)
    ap.add_argument("--cite-missing", action="store_true", help="only look up papers without a citation count")
    ap.add_argument("--no-citing", action="store_true", help="skip the 'citing your work' refresh")
    ap.add_argument("--reclassify", action="store_true", help="re-run classifier on stored papers")
    ap.add_argument("--cite-months", type=int, default=3,
                    help="refresh INSPIRE citations for the last N months (0 = all, -1 = none)")
    a = ap.parse_args()
    global CHUNK_DAYS, KEEP_OTHER
    CHUNK_DAYS = max(1, a.chunk_days)
    KEEP_OTHER = not a.no_other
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
        update_replaced(start, end)
        known = catchup_listings(exact_listings())
        miss = missing_listed(known)
        if miss:
            log(f"  {len(miss)} listed papers were not in the date query: fetching them by id")
            merge(fetch_ids(miss))
        apply_listings(known)
    if a.ids:  # backfill: papers by id
        ids = parse_ids(a.ids)
        got = fetch_ids(ids)
        log(f"  backfill: {len(got)} of {len(ids)} papers fetched by id")
        merge(got)
        apply_listings(json.loads(LISTED_CACHE.read_text()) if LISTED_CACHE.exists() else {})

    if not a.no_published and (not a.no_fetch or a.pub_start):
        pe = a.pub_end or a.end or dt.datetime.now(dt.timezone.utc).date()
        ps = a.pub_start or a.start or pe - dt.timedelta(days=a.days)
        log(f"Journal tracker {ps} .. {pe}")
        try:
            update_published(ps, pe)
            import journals
            journals.enrich(DATA, journals.pub_map([DATA]))
        except Exception as e:  # noqa: BLE001 - never let the tracker break the daily run
            log(f"  ! journal tracker failed: {e}")

    months = sorted(f.stem for f in PAPERS.glob("*.json"))
    if a.cite_missing:
        refresh_citations(months, only_missing=True)
    elif a.cite_months >= 0:
        sel = months if a.cite_months == 0 else months[-a.cite_months:]
        refresh_citations(sel)
    if not a.no_citing:
        refresh_citing()
    months, stats = build_stats()
    write_index(months, stats)
    log("done.")


if __name__ == "__main__":
    main()
