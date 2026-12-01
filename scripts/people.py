#!/usr/bin/env python3
"""
Researcher directory for the "People" page, built from the papers in the research areas + INSPIRE.

  python scripts/people.py               # incremental (re-uses cached author lists of papers)
  python scripts/people.py --since 2020-01

For every paper since --since with an INSPIRE record and at most MAX_AUTHORS authors
(large collaborations are skipped), INSPIRE gives each author's profile id, BAI and affiliation.
Researchers with at least MIN_PAPERS such papers are kept; their institution gives the country
and their INSPIRE profile the current position (faculty / postdoc / PhD).

Writes data/people.json (compact) and keeps a cache in data/cache/people_papers.json.gz.
"""
import argparse
import collections
import datetime as dt
import gzip
import json
import pathlib
import sys
import time
import urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import update as U  # noqa: E402

MAX_AUTHORS = 30
MIN_PAPERS = 3
API = "https://inspirehep.net/api/"
CACHE = U.DATA / "cache" / "people_papers.json.gz"
ROLE = {"SENIOR": "Faculty", "STAFF": "Faculty", "JUNIOR": "Junior faculty", "VISITOR": "Visitor",
        "PD": "Postdoc", "POSTDOC": "Postdoc", "PHD": "PhD", "MASTER": "Student", "UNDERGRADUATE": "Student"}

# roles set by hand (INSPIRE author id -> role); these win over INSPIRE
ROLE_OVERRIDES = {
    1041328: "Faculty",  # Soumitra Nandi, IIT Guwahati
}
FACULTY_RANKS = {"SENIOR", "STAFF", "JUNIOR"}


def role_of(positions):
    """Role from the current INSPIRE position. When that position has no rank, someone whose earlier
    positions were postdoc or faculty is taken to hold a permanent (faculty) post now."""
    cur = [p for p in positions if p.get("current")] or positions[:1]
    if not cur:
        return ""
    rk = cur[0].get("rank", "")
    if rk:
        return ROLE.get(rk, "Researcher")
    past = {p.get("rank", "") for p in positions if p is not cur[0]}
    if past & (FACULTY_RANKS | {"POSTDOC", "PD"}):
        return "Faculty"
    return ""


def rid(ref):
    return int(ref.rsplit("/", 1)[-1]) if ref else None


def inspire(kind, q, fields, size=50):
    url = API + kind + "?" + urllib.parse.urlencode({"q": q, "size": size, "fields": fields})
    for attempt in range(4):
        try:
            return json.loads(U.http_get(url, tries=3))["hits"]["hits"]
        except Exception as e:  # noqa: BLE001
            U.log(f"  ! INSPIRE {kind}: {e}")
            time.sleep(5 * (attempt + 1))
    return []


def name_of(full):
    last, _, first = full.partition(",")
    return f"{first.strip()} {last.strip()}".strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--since", default=None, help="YYYY-MM (default: 10 years back)")
    a = ap.parse_args()
    since = a.since or f"{dt.date.today().year - 10}-01"  # area share over the last 10 years

    # papers in the research areas since `since`
    papers = {}
    for f in sorted(U.PAPERS.glob("*.json")):
        if f.stem < since:
            continue
        for p in json.loads(f.read_text()):
            if p.get("inspire") and len(p["authors"]) <= MAX_AUTHORS and p["topics"][0] != "other":
                papers[int(p["inspire"])] = p
    U.log(f"{len(papers)} papers since {since} with INSPIRE records and <= {MAX_AUTHORS} authors")

    cache = json.loads(gzip.decompress(CACHE.read_bytes())) if CACHE.exists() else {}
    todo = [r for r in papers if str(r) not in cache]
    U.log(f"  author lists to fetch: {len(todo)} (cached {len(papers) - len(todo)})")
    for i in range(0, len(todo), 40):
        chunk = todo[i:i + 40]
        for h in inspire("literature", " or ".join(f"control_number:{r}" for r in chunk), "control_number,authors.record,authors.affiliations.record"):
            md = h["metadata"]
            aus = md.get("authors", [])
            rows = []
            if len(aus) <= MAX_AUTHORS:  # arXiv may list "X Collaboration" as one author; INSPIRE has all members
                for au in aus:
                    aff = (au.get("affiliations") or [{}])[0]
                    rows.append([rid(au.get("record", {}).get("$ref")), rid(aff.get("record", {}).get("$ref"))])
            cache[str(md["control_number"])] = rows
        for r in chunk:  # papers INSPIRE did not return
            cache.setdefault(str(r), [])
        if i % 2000 == 0:
            U.log(f"  {i}/{len(todo)}")
            CACHE.parent.mkdir(parents=True, exist_ok=True)
            CACHE.write_bytes(gzip.compress(json.dumps(cache, separators=(",", ":")).encode()))
        time.sleep(0.5)
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_bytes(gzip.compress(json.dumps(cache, separators=(",", ":")).encode()))

    # aggregate per INSPIRE author profile
    people = {}
    for r, p in papers.items():
        for aid, inst in cache.get(str(r), []):
            if not aid:
                continue
            x = people.setdefault(aid, {"name": "", "bai": "", "n": 0, "cites": 0, "areas": collections.Counter(),
                                        "tags": collections.Counter(), "last": "", "inst": None, "aff": ""})
            x["n"] += 1
            x["cites"] += p.get("cites", 0) or 0
            x["areas"][p["topics"][0]] += 1
            x["tags"].update(p.get("tags", []))
            if p["date"] >= x["last"]:
                x["last"] = p["date"]
                if inst:
                    x["inst"] = inst
    keep = {k: v for k, v in people.items() if v["n"] >= MIN_PAPERS}
    U.log(f"{len(people)} authors, {len(keep)} with >= {MIN_PAPERS} papers")

    # institution -> country
    insts = sorted({v["inst"] for v in keep.values() if v["inst"]})
    country = {}
    for i in range(0, len(insts), 40):
        for h in inspire("institutions", "control_number:(" + " OR ".join(str(x) for x in insts[i:i + 40]) + ")", "control_number,addresses,legacy_ICN"):
            md = h["metadata"]
            ad = (md.get("addresses") or [{}])[0]
            country[md["control_number"]] = (ad.get("country") or "", ad.get("country_code") or "", md.get("legacy_ICN") or "")
        time.sleep(0.5)
    U.log(f"  {len(country)} institutions resolved")

    # current position (rank) from author profiles
    rank = {}
    ids = sorted(keep)
    for i in range(0, len(ids), 40):
        for h in inspire("authors", "control_number:(" + " OR ".join(str(x) for x in ids[i:i + 40]) + ")", "control_number,positions,name,ids"):
            md = h["metadata"]
            if md["control_number"] not in keep:
                continue
            nm = md.get("name", {})
            keep[md["control_number"]]["name"] = nm.get("preferred_name") or nm.get("value", "")
            keep[md["control_number"]]["bai"] = next((x["value"] for x in md.get("ids", []) if x.get("schema") == "INSPIRE BAI"), "")
            pos = [p for p in md.get("positions", []) if p.get("current")] or md.get("positions", [])[:1]
            if pos:
                role = ROLE_OVERRIDES.get(md["control_number"]) or role_of(md.get("positions", []))
                rank[md["control_number"]] = (role, pos[0].get("institution", ""), rid(pos[0].get("record", {}).get("$ref")))
        if i % 2000 == 0:
            U.log(f"  profiles {i}/{len(ids)}")
        time.sleep(0.5)

    # the country follows the current position (INSPIRE profile) when known, else the latest paper's affiliation
    extra = sorted({v[2] for v in rank.values() if v[2] and v[2] not in country})
    for i in range(0, len(extra), 40):
        for h in inspire("institutions", "control_number:(" + " OR ".join(str(x) for x in extra[i:i + 40]) + ")", "control_number,addresses,legacy_ICN"):
            md = h["metadata"]
            ad = (md.get("addresses") or [{}])[0]
            country[md["control_number"]] = (ad.get("country") or "", ad.get("country_code") or "", md.get("legacy_ICN") or "")
        time.sleep(0.5)
    U.log(f"  {len(extra)} more institutions from current positions")

    rows, by_country = [], collections.Counter()
    for aid, v in keep.items():
        role, cur_inst, cur_rec = rank.get(aid, ("", "", None))
        cn, cc, icn = country.get(cur_rec) if cur_rec in country and country[cur_rec][0] else country.get(v["inst"], ("", "", ""))
        if cur_rec in country and country[cur_rec][0]:
            cur_inst = cur_inst or country[cur_rec][2]
        if not v["name"]:
            continue  # profile not found on INSPIRE
        by_country[cn or "Unknown"] += 1
        nm = v["name"] if "," not in v["name"] else name_of(v["name"])
        rows.append([aid, nm, v["bai"], cur_inst or icn, cn, cc, role, v["n"], v["cites"],
                     dict(v["areas"].most_common()), [t for t, _ in v["tags"].most_common(6)], v["last"]])
    rows.sort(key=lambda r: (-r[7], -r[8]))
    out = {"updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d"), "since": since, "min_papers": MIN_PAPERS,
           "max_authors": MAX_AUTHORS,
           "fields": ["inspire_id", "name", "bai", "institution", "country", "cc", "role", "papers", "cites", "areas", "tags", "last"],
           "countries": dict(by_country.most_common()), "people": rows}
    (U.DATA / "people.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    U.log(f"wrote data/people.json: {len(rows)} researchers in {len(by_country)} countries")


if __name__ == "__main__":
    main()
