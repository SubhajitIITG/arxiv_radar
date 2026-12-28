#!/usr/bin/env python3
"""
Conferences for the owner-only "Conferences" page (written to the PRIVATE repo: private/conferences.json).

Source
  INSPIRE-HEP conferences   every upcoming conference (inspirehep.net/conferences?start_date=upcoming).
                            Kept: HEP phenomenology, theory, experiment and lattice meetings, plus
                            cosmology/astro meetings that fall into your research areas.
Every conference is run through the paper classifier: meetings in your areas (Flavor, EFT, Collider,
Neutrino, DM & Cosmo) or with a good match to your research profile are highlighted on the page.
A conference stays listed until it closes (INSPIRE drops it from "upcoming" once it has opened).

  python scripts/conferences.py
"""
import datetime as dt
import html
import json
import os
import pathlib
import re
import sys
import time
import urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import my_profile  # noqa: E402
import update as U  # noqa: E402
from classify import classify, profile_match, short_tags  # noqa: E402

INSPIRE_CONF = "https://inspirehep.net/api/conferences"
HEP = {"Phenomenology-HEP", "Theory-HEP", "Experiment-HEP", "Lattice"}
NEAR = {"Gravitation and Cosmology", "Astrophysics", "Theory-Nucl", "Experiment-Nucl"}
MAIN = {"flavor", "eft", "collider", "neutrino", "cosmo"}


def text(h):
    h = re.sub(r"<(br|/p|/div|/li)[^>]*>", "\n", h or "", flags=re.I)
    t = html.unescape(re.sub(r"<[^>]+>", " ", h))
    return re.sub(r"[ \t\r\f\v]+", " ", re.sub(r"\n\s*\n+", "\n", t)).strip()


def summary(t, n=420):
    t = re.sub(r"\s+", " ", t).strip()
    return t if len(t) <= n else t[:n].rsplit(" ", 1)[0] + "…"


def conf_from(m):
    t0 = (m.get("titles") or [{}])[0]
    title = (t0.get("title") or "").strip()
    sub = (t0.get("subtitle") or "").strip()
    cats = [c.get("term", "") for c in m.get("inspire_categories", []) if c.get("term")]
    kw = [k.get("value", "").strip(" ,") for k in m.get("keywords", []) if k.get("value")]
    body = text((m.get("short_description") or {}).get("value", ""))
    a = (m.get("addresses") or [{}])[0]
    city = ", ".join(x for x in (a.get("cities") or [])[:1] + ([a.get("state")] if a.get("state") else []) if x)
    online = not a.get("country") and bool(re.search(r"\bonline|virtual|zoom\b", title + " " + body, re.I))
    urls = [u["value"] for u in m.get("urls", []) if u.get("value")]
    cid = m["control_number"]
    c = {
        "id": f"inspire:{cid}", "title": title, "subtitle": sub,
        "acronym": (m.get("acronyms") or [""])[0], "series": [s.get("name") for s in m.get("series", []) if s.get("name")],
        "city": city, "country": a.get("country", "") or ("Online" if online else ""),
        "opening": m.get("opening_date", ""), "closing": m.get("closing_date", "") or m.get("opening_date", ""),
        "url": urls[0] if urls else "", "inspire": f"https://inspirehep.net/conferences/{cid}",
        "categories": cats, "keywords": kw[:8],
        "contact": "; ".join(x.get("name", "") for x in m.get("contact_details", []) if x.get("name"))[:200],
        "cnum": m.get("cnum", ""), "core": bool(m.get("core")),
        "summary": summary(body), "_body": body,
    }
    blob = " ".join([sub, " ".join(kw), body])
    areas, _, subs = classify(title, blob)
    match, why, _ = profile_match(title, blob, [])
    c.update(areas=areas, match=match, why=why,
             tags=short_tags({"title": title, "abstract": blob, "subtopics": subs, "primary": ""})[:6])
    return c


# ---------------------------------------------------------------- deadlines (abstracts, registration)
# INSPIRE has no deadlines, so they are read from the conference website: Indico's "Call for Abstracts"
# page (opening day, submission deadline, open/closed), and sentences such as "Deadline for registration:
# December 15th" on the Indico overview, on other websites and in the INSPIRE description.
PAGE_REFRESH_DAYS = 3
MONTHS = {m: i + 1 for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}
_MON = r"(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?"
_DATE = re.compile(r"(?:(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?" + _MON + r",?\s*(20\d\d)?)|(?:" + _MON + r"\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(20\d\d)?)|(20\d\d)-(\d\d)-(\d\d)|(\d{1,2})[./](\d{1,2})[./](20\d\d)", re.I)


def parse_date(s, ref):
    """First date in s (day-month or month-day, year optional: taken from the conference year)."""
    m = _DATE.search(s)
    if not m:
        return ""
    g = m.groups()
    try:
        if g[0]:
            d, mo, y = int(g[0]), MONTHS[g[1][:3].lower()], g[2]
        elif g[3]:
            mo, d, y = MONTHS[g[3][:3].lower()], int(g[4]), g[5]
        elif g[6]:
            return dt.date(int(g[6]), int(g[7]), int(g[8])).isoformat()
        else:
            return dt.date(int(g[11]), int(g[10]), int(g[9])).isoformat()
        if y:
            return dt.date(int(y), mo, d).isoformat()
        r = dt.date.fromisoformat(ref)  # no year: the last such date before the conference opens
        x = dt.date(r.year, mo, d)
        return (x if x <= r else dt.date(r.year - 1, mo, d)).isoformat()
    except (ValueError, KeyError):
        return ""


_KIND = {
    "abstract": re.compile(r"(abstracts?|contribut\w*|talks?|posters?|papers?)\s+(submission\s+)?(deadline|due|until|by)|deadline\s+(for|of)\s+(the\s+)?(abstract|contribut|talk|poster|submission)|submission\s+deadline|call for (abstracts|contributions|papers)\s+(closes|deadline)", re.I),
    "registration": re.compile(r"(?<!early[ -])(?<!early bird )registration\s+(deadline|closes|due|until|ends)|deadline\s+(for|of)\s+(the\s+)?(?!early)(registration|application)|(application|apply)\s+(deadline|by|before|until)|applications?\s+(close|due)", re.I),
}


def text_deadlines(t, ref):
    out = {}
    for kind, rx in _KIND.items():
        for m in rx.finditer(t):
            d = parse_date(t[m.end(): m.end() + 45], ref)
            if d and d <= ref and kind not in out:
                out[kind] = d
    return out


def fetch_page(url):
    """One quick try (conference websites are extras: a slow or refusing site is skipped until the next read)."""
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": U.UA, "Accept": "text/html"})
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read(3_000_000).decode(r.headers.get_content_charset() or "utf-8", "ignore")


def page_text(url):
    raw = fetch_page(url)
    raw = re.sub(r"<script.*?</script>|<style.*?</style>", " ", raw, flags=re.S | re.I)
    t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " | ", raw)))
    return re.sub(r"(\s*\|\s*)+", " | ", t)


def indico_base(url):
    """(site, event id) of an Indico event link, following /e/<shortcut> redirects."""
    m = re.match(r"(https?://[^/]+)/(?:event/(\d+)|e/([\w.-]+))", url)
    if not m:
        return None
    if m.group(2):
        return m.group(1), m.group(2)
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": U.UA})
    with urllib.request.urlopen(req, timeout=25) as r:
        m2 = re.search(r"/event/(\d+)", r.geturl())
    return (m.group(1), m2.group(1)) if m2 else None


def read_deadlines(c):
    """{"abstract": date, "abstract_state": open|closed|soon|"", "registration": date, "from": where}"""
    out = {"abstract": "", "abstract_state": "", "registration": "", "from": ""}
    ref = c["opening"] or "2100-01-01"
    url = c.get("url") or ""
    texts = [c.get("_body", "")]
    if url:
        b = None
        if re.search(r"indico|agenda\.infn\.it|/event/\d+|/e/", url):
            try:
                b = indico_base(url)
            except Exception as e:  # noqa: BLE001
                U.log(f"  ! {url}: {e}")
        if b:
            site, eid = b
            try:
                t = page_text(f"{site}/event/{eid}/abstracts/")
                m = re.search(r"Submission deadline \| ([^|]{6,40})", t)
                if m:
                    out["abstract"] = parse_date(m.group(1), "2100-01-01")
                if re.search(r"submission period has ended|call for abstracts is closed|submission period is over", t, re.I):
                    out["abstract_state"] = "closed"
                elif re.search(r"submission period is open|call for abstracts is open", t, re.I):
                    out["abstract_state"] = "open"
                elif re.search(r"submission period (has not started|will start|starts)|call for abstracts (is not open yet|will open)", t, re.I):
                    out["abstract_state"] = "soon"
                if out["abstract"] or out["abstract_state"]:
                    out["from"] = "Indico call for abstracts"
                texts.append(t.split("Call for Abstracts", 2)[-1][:6000])
            except Exception:  # noqa: BLE001 - no call for abstracts on this event
                pass
            try:
                texts.append(page_text(f"{site}/event/{eid}/")[:20000])
            except Exception as e:  # noqa: BLE001
                U.log(f"  ! {url}: {e}")
        else:
            try:
                texts.append(page_text(url)[:30000])
            except Exception as e:  # noqa: BLE001
                U.log(f"  ! {url}: {e}")
    found = text_deadlines(" | ".join(texts), ref)
    if not out["abstract"] and not out["abstract_state"] and found.get("abstract"):
        out["abstract"] = found["abstract"]
        out["from"] = out["from"] or "conference website"
    if found.get("registration"):
        out["registration"] = found["registration"]
        out["from"] = out["from"] or "conference website"
    return out


def add_deadlines(confs, pdir):
    cf = pdir / "conferences_pages_cache.json"
    cache = json.loads(cf.read_text()) if cf.exists() else {}
    today = dt.date.today()
    read = 0
    for c in confs:
        k = c["id"]
        hit = cache.get(k)
        if not hit or hit.get("url") != c.get("url") or (today - dt.date.fromisoformat(hit.get("fetched", "2000-01-01"))).days >= PAGE_REFRESH_DAYS:
            hit = {**read_deadlines(c), "url": c.get("url"), "fetched": today.isoformat()}
            cache[k] = hit
            read += 1
            time.sleep(0.5)
        c["deadlines"] = {x: hit.get(x, "") for x in ("abstract", "abstract_state", "registration", "from")}
        c.pop("_body", None)
    ids = {c["id"] for c in confs}
    cf.write_text(json.dumps({k: v for k, v in cache.items() if k in ids}, separators=(",", ":")))
    n = sum(1 for c in confs if c["deadlines"]["abstract"] or c["deadlines"]["registration"] or c["deadlines"]["abstract_state"])
    U.log(f"  deadlines: found for {n} of {len(confs)} conferences ({read} websites read)")


def keep(c):
    cats = set(c["categories"])
    if cats & HEP:
        return True
    return bool(cats & NEAR) and bool(set(c["areas"]) & MAIN or c["why"])


def inspire_conferences():
    out, page = [], 1
    while True:
        q = urllib.parse.urlencode({"start_date": "upcoming", "sort": "dateasc", "size": 100, "page": page})
        d = json.loads(U.http_get(f"{INSPIRE_CONF}?{q}", tries=4))
        hits = d["hits"]["hits"]
        for h in hits:
            try:
                c = conf_from(h["metadata"])
            except Exception as e:  # noqa: BLE001 - one odd record must not stop the list
                U.log(f"  ! conference {h.get('id')}: {e}")
                continue
            if keep(c):
                out.append(c)
        if len(hits) < 100 or page >= 10:
            break
        page += 1
        time.sleep(1)
    U.log(f"  INSPIRE: {len(out)} upcoming HEP conferences ({d['hits']['total']} upcoming in all fields)")
    return out


def main():
    pdir = my_profile.PRIVATE_DIR
    if not pdir:
        U.log("conferences: no private directory, skipped")
        return
    f = pdir / "conferences.json"
    prev = json.loads(f.read_text()) if f.exists() else {}
    old = {c["id"]: c for c in prev.get("conferences", [])}
    now = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    today = dt.date.today().isoformat()
    sources = prev.get("sources", {})
    failed = []
    fresh = {}
    try:
        got = inspire_conferences()
        sources["INSPIRE"] = {"ok": now, "count": len(got), "tried": now}
        for c in got:
            c["first_seen"] = old.get(c["id"], {}).get("first_seen") or today
            fresh[c["id"]] = c
    except Exception as e:  # noqa: BLE001 - keep the previous list
        U.log(f"  ! conferences failed: {e}")
        failed.append(f"INSPIRE conferences: {e}"[:200])
        sources["INSPIRE"] = {**sources.get("INSPIRE", {}), "tried": now, "error": str(e)[:200]}
    # INSPIRE stops listing a meeting as "upcoming" once it opens: keep it until it closes
    for k, c in old.items():
        if k not in fresh and (c.get("closing") or c.get("opening") or "") >= today:
            fresh[k] = c
    confs = sorted(fresh.values(), key=lambda c: (c.get("opening") or "9999", c["title"]))
    try:
        add_deadlines(confs, pdir)
    except Exception as e:  # noqa: BLE001 - deadlines are extra: never lose the list for them
        U.log(f"  ! deadlines: {e}")
        for c in confs:
            c.pop("_body", None)
    f.write_text(json.dumps({"updated": now, "failed": failed, "sources": sources, "conferences": confs},
                            ensure_ascii=False, separators=(",", ":")))
    mine = sum(1 for c in confs if set(c["areas"]) & MAIN or c["why"])
    U.log(f"conferences: {len(confs)} upcoming ({mine} in your areas) -> {f}")
    if failed:  # the workflow turns this into a failed run, so GitHub emails the owner
        if os.environ.get("PROBLEMS_FILE"):
            with open(os.environ["PROBLEMS_FILE"], "a") as pf:
                pf.write("Conference source not reachable (previous list kept): " + "; ".join(failed) + "\n")
        raise SystemExit(1)


if __name__ == "__main__":
    main()
