"""
"Recently published" tracker for PRL, PRD, JHEP, EPJC and PLB.

Two independent sources, merged by DOI / arXiv id:
  1. the journals themselves, via Crossref (every DOI the publisher registered that day);
     INSPIRE then supplies the arXiv id and abstract when Crossref has none (APS, Elsevier);
  2. arXiv replacements: papers in hep-ph/ex/lat whose journal reference names one of the journals.
Only papers that fall in the research areas (classify.py) or match the personal profile are kept.

Writes data/published/YYYY-MM.json (by publication date).
"""
import datetime as dt
import html
import json
import pathlib
import re
import sys
import time
import urllib.parse
import xml.etree.ElementTree as ET

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from classify import MATCH_THRESHOLD, classify, profile_match, short_tags, summarize  # noqa: E402

JOURNALS = {  # short name -> (Crossref ISSN(s), journal-ref regex)
    "PRL": ("0031-9007", r"Phys\.?\s*Rev\.?\s*Lett"),
    "PRD": (("2470-0010", "1550-2368", "1550-7998"), r"Phys\.?\s*Rev\.?\s*D\b"),  # ISSN changed in 2016
    "JHEP": ("1029-8479", r"\bJHEP\b|J\.?\s*High\s*Energy\s*Phys"),
    "EPJC": (("1434-6052", "1434-6044"), r"Eur\.?\s*Phys\.?\s*J\.?\s*C\b"),
    "PLB": ("0370-2693", r"Phys\.?\s*Lett\.?\s*B\b"),
    "NPB": ("0550-3213", r"Nucl\.?\s*Phys\.?\s*B\b"),
}
CROSSREF = "https://api.crossref.org/journals/{issn}/works"
INSPIRE = "https://inspirehep.net/api/literature"


def _clean(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def _jats_abstract(a):
    a = re.sub(r"<jats:title>.*?</jats:title>", " ", a or "", flags=re.S)
    return _clean(a)


def crossref(journal, start, end, http_get, log):
    issns = JOURNALS[journal][0]
    out, seen = [], set()
    for issn in ([issns] if isinstance(issns, str) else issns):
        for it in _crossref_issn(journal, issn, start, end, http_get, log):
            if it["doi"] not in seen:
                seen.add(it["doi"])
                out.append(it)
    log(f"  Crossref {journal}: {len(out)} articles {start}..{end}")
    return out


def _crossref_issn(journal, issn, start, end, http_get, log):
    out, cursor = [], "*"
    while True:
        q = urllib.parse.urlencode({
            "filter": f"from-created-date:{start},until-created-date:{end},type:journal-article",
            "rows": 500, "cursor": cursor,
            "select": "DOI,title,author,abstract,created,published,volume,article-number,page,container-title"})
        try:
            msg = json.loads(http_get(CROSSREF.format(issn=issn) + "?" + q, tries=4))["message"]
        except Exception as e:  # noqa: BLE001
            log(f"  ! Crossref {journal}: {e}")
            break
        items = msg.get("items", [])
        for it in items:
            if not it.get("title"):
                continue
            num = it.get("article-number") or it.get("page") or ""
            out.append({
                "doi": it["DOI"].lower(),
                "pub": journal,
                "jref": " ".join(x for x in [journal, (it.get("volume") or "") + ("," if it.get("volume") and num else ""), num] if x),
                "date": "-".join(f"{x:02d}" for x in it["created"]["date-parts"][0]),
                "title": _clean(it["title"][0]),
                "authors": [_clean(f"{a.get('given', '')} {a.get('family', '')}") for a in it.get("author", [])],
                "abstract": _jats_abstract(it.get("abstract", "")),
            })
        cursor = msg.get("next-cursor")
        if len(items) < 500 or not cursor:
            break
        time.sleep(1)
    return out


def inspire_by_doi(dois, http_get, log):
    """doi -> {arxiv, abstract, cites, texkey, inspire, cats}"""
    res = {}
    for i in range(0, len(dois), 25):
        chunk = dois[i:i + 25]
        q = " or ".join(f'doi:"{d}"' for d in chunk)
        url = INSPIRE + "?" + urllib.parse.urlencode({"q": q, "size": 50, "fields":
              "dois,arxiv_eprints,abstracts,citation_count,texkeys,control_number"})
        try:
            hits = json.loads(http_get(url, tries=3))["hits"]["hits"]
        except Exception as e:  # noqa: BLE001
            log(f"  ! INSPIRE doi lookup: {e}")
            hits = []
        for h in hits:
            md = h["metadata"]
            ab = next((a["value"] for a in md.get("abstracts", []) if "arXiv" in a.get("source", "")), None) \
                or (md.get("abstracts") or [{}])[0].get("value", "")
            ep = (md.get("arxiv_eprints") or [{}])[0]
            info = {"arxiv": ep.get("value", ""), "cats": ep.get("categories", []), "abstract": _clean(ab),
                    "cites": md.get("citation_count", 0), "texkey": (md.get("texkeys") or [""])[0],
                    "inspire": md.get("control_number")}
            for d in md.get("dois", []):
                res[d["value"].lower()] = info
        time.sleep(0.6)
    return res


def _norm(t):
    return re.sub(r"[^a-z0-9]", "", re.sub(r"\$[^$]*\$", "", (t or "").lower()))[:70]


def inspire_by_title(items, http_get, log):
    """Fallback for brand-new articles whose DOI is not yet on INSPIRE: match on exact title."""
    res = {}
    todo = [it for it in items if len(_norm(it["title"])) >= 25]
    for i in range(0, len(todo), 8):
        chunk = todo[i:i + 8]
        q = " or ".join('t "' + re.sub(r'["\\$]', " ", it["title"])[:150] + '"' for it in chunk)
        url = INSPIRE + "?" + urllib.parse.urlencode({"q": q, "size": 40, "fields":
              "titles,arxiv_eprints,abstracts,citation_count,texkeys,control_number"})
        try:
            hits = json.loads(http_get(url, tries=3))["hits"]["hits"]
        except Exception as e:  # noqa: BLE001
            log(f"  ! INSPIRE title lookup: {e}")
            hits = []
        by_t = {}
        for h in hits:
            md = h["metadata"]
            ep = (md.get("arxiv_eprints") or [{}])[0]
            if not ep.get("value"):
                continue
            ab = next((a["value"] for a in md.get("abstracts", []) if "arXiv" in a.get("source", "")), None) \
                or (md.get("abstracts") or [{}])[0].get("value", "")
            info = {"arxiv": ep["value"], "cats": ep.get("categories", []), "abstract": _clean(ab),
                    "cites": md.get("citation_count", 0), "texkey": (md.get("texkeys") or [""])[0],
                    "inspire": md.get("control_number")}
            for t in md.get("titles", []):
                by_t[_norm(t.get("title"))] = info
        for it in chunk:
            if _norm(it["title"]) in by_t:
                res[it["doi"]] = by_t[_norm(it["title"])]
        time.sleep(0.6)
    log(f"  INSPIRE title matches: {len(res)}/{len(todo)}")
    return res


def arxiv_replacements(start, end, fetch_xml, log):
    """hep papers updated in the window whose journal_ref names a tracked journal."""
    NS = {"a": "http://www.w3.org/2005/Atom", "arxiv": "http://arxiv.org/schemas/atom",
          "os": "http://a9.com/-/spec/opensearch/1.1/"}
    q = "(cat:hep-ph OR cat:hep-ex OR cat:hep-lat) AND lastUpdatedDate:" \
        f"[{start.replace('-', '')}0000 TO {end.replace('-', '')}2359]"
    out, off = [], 0
    while True:
        root = ET.fromstring(fetch_xml(q, off))
        total = int(root.find("os:totalResults", NS).text)
        es = root.findall("a:entry", NS)
        for e in es:
            jr = e.find("arxiv:journal_ref", NS)
            if jr is None:
                continue
            jt = _clean(jr.text)
            pub = next((k for k, (_, rx) in JOURNALS.items() if re.search(rx, jt)), None)
            if not pub:
                continue
            doi = e.find("arxiv:doi", NS)
            aid = re.sub(r"v\d+$", "", e.find("a:id", NS).text.rsplit("/abs/", 1)[-1])
            prim = e.find("arxiv:primary_category", NS)
            out.append({"doi": _clean(doi.text).lower() if doi is not None else "", "pub": pub, "jref": jt,
                        "date": e.find("a:updated", NS).text[:10], "arxiv": aid,
                        "title": _clean(e.find("a:title", NS).text), "abstract": _clean(e.find("a:summary", NS).text),
                        "authors": [_clean(a.find("a:name", NS).text) for a in e.findall("a:author", NS)],
                        "cats": [c.get("term") for c in e.findall("a:category", NS)],
                        "primary": prim.get("term") if prim is not None else ""})
        off += len(es)
        if not es or off >= total:
            break
        time.sleep(3.5)
    log(f"  arXiv replacements with tracked journal refs: {len(out)}")
    return out


def build(start, end, http_get, fetch_xml, arxiv_lookup, data_dir, log, titles=True, replacements=True, journals=None):
    """Fetch, merge, classify and store published papers between start and end (ISO dates)."""
    items = {}
    for j in (journals or JOURNALS):
        for it in crossref(j, start, end, http_get, log):
            items[it["doi"]] = {**it, "sources": ["journal"]}
        time.sleep(1)
    need = [d for d, it in items.items()]
    info = inspire_by_doi(need, http_get, log)
    if titles:  # only needed for brand-new articles; old DOIs are already linked on INSPIRE
        missing = [it for d, it in items.items() if d not in info]
        info.update(inspire_by_title(missing, http_get, log))
    for d, it in items.items():
        x = info.get(d)
        if x:
            it["arxiv"] = x["arxiv"]
            it["cats"] = x["cats"]
            it["cites"] = x["cites"]
            it["texkey"] = x["texkey"]
            it["inspire"] = x["inspire"]
            if not it["abstract"]:
                it["abstract"] = x["abstract"]
    try:
        for r in (arxiv_replacements(start, end, fetch_xml, log) if replacements else []):
            key = r["doi"] or ("arxiv:" + r["arxiv"])
            if key in items:
                items[key]["sources"] = sorted(set(items[key]["sources"] + ["arXiv"]))
                items[key].setdefault("arxiv", r["arxiv"])
            else:
                items[key] = {**r, "sources": ["arXiv"]}
    except Exception as e:  # noqa: BLE001
        log(f"  ! arXiv replacements failed: {e}")

    kept = {}
    for key, it in items.items():
        known = arxiv_lookup(it.get("arxiv", "")) if it.get("arxiv") else None
        if known:  # reuse the classification of the arXiv version
            for k in ("topics", "scores", "subtopics", "summary", "match", "why", "watch", "tags", "primary", "cats"):
                if k in known:
                    it[k] = known[k]
            if not it.get("abstract"):
                it["abstract"] = known["abstract"]
        else:
            if not it.get("abstract") and len(it["title"]) < 20:
                continue
            cats, scores, subs = classify(it["title"], it.get("abstract", ""), it.get("authors") or [], it.get("comment", ""))
            m, why, watch = profile_match(it["title"], it.get("abstract", ""), it["authors"])
            if not cats and m < MATCH_THRESHOLD and not watch:
                continue
            it.update(topics=cats or ["other"], scores=scores or {"other": 0}, subtopics=subs, match=m, why=why, watch=watch,
                      summary=summarize(it["abstract"]) if it.get("abstract") else {"aim": "", "result": ""})
            it.setdefault("primary", "")
            it.setdefault("cats", [])
            it["tags"] = short_tags(it)
        if not it.get("topics") or (it["topics"] == ["other"] and it.get("match", 0) < MATCH_THRESHOLD and not it.get("watch")):
            continue
        it["id"] = it.get("arxiv") or ("doi:" + it["doi"])
        if relevant(it):
            kept[key] = it

    pdir = data_dir / "published"
    pdir.mkdir(parents=True, exist_ok=True)
    by_month = {}
    for it in kept.values():
        by_month.setdefault(it["date"][:7], []).append(it)
    for m, lst in by_month.items():
        f = pdir / f"{m}.json"
        old = {x.get("doi") or x["id"]: x for x in json.loads(f.read_text())} if f.exists() else {}
        for it in lst:
            k = it.get("doi") or it["id"]
            if k in old:
                it["sources"] = sorted(set(old[k].get("sources", []) + it["sources"]))
            old[k] = it
        f.write_text(json.dumps(sorted(old.values(), key=lambda x: (x["date"], x["id"]), reverse=True),
                                ensure_ascii=False, separators=(",", ":")))
        log(f"  published {m}: {len(lst)} relevant (now {len(old)})")
    return sorted(by_month)


SKIP_TITLE = re.compile(r"^(erratum|publisher'?s note|retraction|correction|addendum|editorial)\b", re.I)
PUB_MIN_SCORE = 5.0  # stricter than the arXiv feed: journal-only records often lack context


def relevant(it):
    if SKIP_TITLE.search(it["title"]):
        return False
    strong = max((it.get("scores") or {}).values() or [0]) >= PUB_MIN_SCORE
    return strong or it.get("match", 0) >= MATCH_THRESHOLD or bool(it.get("watch"))


def clean_files(data_dir, log):
    for f in sorted((data_dir / "published").glob("*.json")):
        lst = json.loads(f.read_text())
        keep = []
        for it in lst:
            it["jref"] = re.sub(r"\s+,", "", it.get("jref", "")).strip()
            if relevant(it):
                keep.append(it)
        f.write_text(json.dumps(keep, ensure_ascii=False, separators=(",", ":")))
        log(f"  cleaned {f.stem}: {len(keep)}/{len(lst)} kept")


def months_available(data_dir):
    return sorted(f.stem for f in (data_dir / "published").glob("*.json"))
