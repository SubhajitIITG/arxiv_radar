#!/usr/bin/env python3
"""
Jobs for the owner-only "Jobs" page (written to the PRIVATE repo: private/jobs.json).

Sources
  INSPIRE-HEP jobs   open POSTDOC positions in hep-ph or hep-th (same filter as inspirehep.net/jobs)
  AcademicJobsOnline the daily RSS feed (most recent ~250 ads); ads in the chosen disciplines are kept
                     until their deadline passes, so the list grows day by day.
Every job is run through the paper classifier: jobs in your areas (Flavor, EFT, Collider, Neutrino,
DM & Cosmo, AI/ML) and with a good match to your research profile are highlighted on the page.

  python scripts/jobs.py
"""
import datetime as dt
import email.utils
import html
import json
import re
import sys
import time
import urllib.parse
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import my_profile  # noqa: E402
import update as U  # noqa: E402
from classify import classify, profile_match, short_tags  # noqa: E402

INSPIRE_JOBS = "https://inspirehep.net/api/jobs"
AJO_RSS = "https://academicjobsonline.org/ajo?joblist-0-0-0-----rss--"
AJO_DISCIPLINES = {  # the disciplines selected on AcademicJobsOnline ("my own")
    "physics", "theoretical physics", "high energy physics", "particle physics", "particle theory",
    "high-energy theory", "quantum field theory", "particle and astroparticle phenomenology",
    "high energy astrophysics", "physics and astronomy", "cosmology/particle astrophysics",
    "particle astrophysics", "cosmology and astroparticle physics",
}
KEEP_AFTER_DEADLINE = 3  # days


def text(h):
    h = re.sub(r"<(br|/p|/div|/li)[^>]*>", "\n", h or "", flags=re.I)
    t = html.unescape(re.sub(r"<[^>]+>", " ", h))
    return re.sub(r"[ \t\r\f\v]+", " ", re.sub(r"\n\s*\n+", "\n", t)).strip()


def summary(t, n=420):
    t = re.sub(r"\s+", " ", t).strip()
    return t if len(t) <= n else t[:n].rsplit(" ", 1)[0] + "…"


def enrich(job, body):
    cats, scores, subs = classify(job["title"], body)
    m, why, _ = profile_match(job["title"], body, [])
    job.update(areas=cats, subtopics=subs, match=m, why=why,
               tags=short_tags({"title": job["title"], "abstract": body, "subtopics": subs, "primary": ""})[:6])
    return job


def inspire_jobs():
    out, page = [], 1
    while True:
        q = urllib.parse.urlencode([("sort", "deadline"), ("size", 100), ("page", page), ("field_of_interest", "hep-ph"),
                                    ("field_of_interest", "hep-th"), ("rank", "POSTDOC"), ("status", "open")])
        d = json.loads(U.http_get(f"{INSPIRE_JOBS}?{q}", tries=4))
        hits = d["hits"]["hits"]
        for h in hits:
            m = h["metadata"]
            body = text(m.get("description", ""))
            urls = [u["value"] for u in m.get("urls", []) if u.get("value")]
            contacts = [c for c in m.get("contact_details", []) if c.get("email") or c.get("name")]
            job = {
                "id": f"inspire:{m['control_number']}", "source": "INSPIRE",
                "title": m.get("position", "").strip(),
                "institution": "; ".join(i.get("value", "") for i in m.get("institutions", [])),
                "region": ", ".join(m.get("regions", [])),
                "ranks": m.get("ranks", []), "fields": m.get("arxiv_categories", []),
                "experiments": [e.get("name") for e in m.get("accelerator_experiments", []) if e.get("name")],
                "deadline": m.get("deadline_date", ""),
                "posted": (m.get("acquisition_source", {}).get("datetime") or "")[:10],
                "url": f"https://inspirehep.net/jobs/{m['control_number']}",
                "apply": urls[0] if urls else "",
                "contact": "; ".join(" ".join(x for x in (c.get("name", ""), f"<{c['email']}>" if c.get("email") else "") if x) for c in contacts),
                "summary": summary(body),
            }
            job["_body"] = body
            out.append(enrich(job, body))
        if len(hits) < 100:
            break
        page += 1
        time.sleep(1)
    U.log(f"  INSPIRE: {len(out)} open postdoc jobs (hep-ph, hep-th)")
    return out


def _date(rfc):
    try:
        return email.utils.parsedate_to_datetime(rfc).date().isoformat()
    except Exception:  # noqa: BLE001
        return ""


def ajo_get(url):
    """AJO always compresses its feed; ask for gzip and unpack it."""
    import gzip
    import urllib.request
    for i in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": U.UA, "Accept-Encoding": "gzip"})
            with urllib.request.urlopen(req, timeout=120) as r:
                b = r.read()
            return (gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b).decode("utf-8", "ignore")
        except Exception as e:  # noqa: BLE001
            U.log(f"  ! AJO: {e}")
            time.sleep(10 * (i + 1))
    raise RuntimeError("AcademicJobsOnline not reachable")


# AJO lists every current ad per discipline on pages like /ajo/HEP (the RSS feed only has the ~250 newest
# ads across all subjects). Ads from the specific disciplines are kept; ads found only under the broad
# "Physics" page are kept when they fall into your research areas or their subjects are particle/HEP/cosmology.
AJO_PAGES = {  # page -> discipline name on AJO
    "HEP": "High Energy Physics", "Particle_Physics": "Particle Physics", "Particle_Theory": "Particle Theory",
    "HET": "High-Energy Theory", "Theor_Phys_": "Theoretical Physics", "QFT": "Quantum Field Theory",
    "cosmology": "Cosmology/Particle Astrophysics", "Particle_Astr_": "Particle Astrophysics", "COSMO": "Cosmology",
    "physics": "Physics",
}
BROAD = {"physics"}
HEP_SUBJECT = re.compile(r"hep|high[- ]energy|particle|phenomenolog|cosmolog|astroparticle|quantum field|dark matter|neutrino|flavou?r|collider|lattice|nuclear theory|string", re.I)
AJO_REFRESH_DAYS = 14
STUDENT = re.compile(r"admission|graduate|ph\.?\s*d|student|intern|undergrad|master|summer school|scholarship", re.I)
STUDENT_TITLE = re.compile(r"^\W*(ph\.?\s*d|doctoral (student|candidate|position)|graduate student|m\.?sc|master|intern|summer)|\bph\.?\s*d\.?\s+(position|student|fellowship|studentship|program)|internship|studentship", re.I)


def ajo_listing(page):
    """(ad id, institution, title) for every current ad on a discipline page."""
    t = ajo_get(f"https://academicjobsonline.org/ajo/{page}")
    out = []
    for blk in re.split(r'<h3 class="x1">', t)[1:]:
        inst = re.sub(r"\s+,", ",", text(blk.split("</h3>", 1)[0]))
        for m in re.finditer(r'<li>\[<a href="/ajo/jobs/(\d+)"[^>]*>([^<]*)</a>\]\s*<span[^>]*>(.*?)</span>', blk, re.S):
            out.append((m.group(1), inst, text(m.group(3))))
    return out


def _field(t, label, stop):
    m = re.search(re.escape(label) + r"\s*(.*?)\s*(?:" + stop + r")", t, re.S)
    return re.sub(r"\s+", " ", m.group(1)).strip(" |") if m else ""


def ajo_detail(aid):
    """Title, type, place, subjects, deadline and text of one AJO ad page."""
    raw = ajo_get(f"https://academicjobsonline.org/ajo/jobs/{aid}")
    t = html.unescape(re.sub(r"<[^>]+>", " | ", raw))
    t = re.sub(r"[ \t\r\f\v]+", " ", t)
    stop = r"Position Title:|Position Type:|Position Location:|Subject Areas:|Appl Deadline:|Position Description:|Application Materials Required:|Apply\b"
    title = _field(t, "Position Title:", stop)
    ptype = _field(t, "Position Type:", stop)
    loc = re.sub(r"\[\s*\|?\s*map\s*\|?\s*\]", "", _field(t, "Position Location:", stop)).strip(" |")
    subj = [x.strip(" |") for x in re.split(r"\s*[,/]\s*\|?", _field(t, "Subject Areas:", stop).replace("|", " ")) if x.strip(" |")]
    dl_txt = _field(t, "Appl Deadline:", stop)
    dates = re.findall(r"(20\d\d)/(\d\d)/(\d\d)", dl_txt)
    posted = re.search(r"posted\s*\|?\s*(20\d\d)/(\d\d)/(\d\d)", dl_txt)
    until = re.search(r"listed until\s*\|?\s*(20\d\d)/(\d\d)/(\d\d)", dl_txt)
    iso = lambda m: f"{m[0]}-{m[1]}-{m[2]}" if m else ""  # noqa: E731
    first = dates[0] if dates else None
    deadline = "" if (posted and first and (first == posted.groups())) else iso(first)
    if until and first and first == until.groups():
        deadline = ""
    head = t.split("Position Description", 1)
    body = re.sub(r"\s*\|\s*", " ", head[-1] if len(head) > 1 else t)
    body = re.sub(r"\s+", " ", body).strip()[:6000]
    outside = "not accepting applications for this job through" in t
    ext = re.search(r"Please apply at\s*\|?\s*(https?://\S+)", t)
    m = re.search(r"Application Materials Required:(.{0,700})", re.sub(r"\s*\|\s*", " ", t))
    return {"title": title, "type": ptype, "location": loc, "subjects": subj[:30], "deadline": deadline,
            "posted": iso(posted.groups()) if posted else "", "ends": iso(until.groups()) if until else "",
            "text": body, "materials": m.group(0) if m else "", "outside": outside,
            "apply": ext.group(1).rstrip(".,)|") if ext else "", "fetched": dt.date.today().isoformat()}


def ajo_jobs():
    pdir = my_profile.PRIVATE_DIR
    cf = pdir / "jobs_ajo_cache.json"
    cache = json.loads(cf.read_text()) if cf.exists() else {}
    seen = {}  # id -> (institution, title, {pages})
    for page in AJO_PAGES:
        try:
            for aid, inst, title in ajo_listing(page):
                seen.setdefault(aid, [inst, title, set()])[2].add(page)
        except Exception as e:  # noqa: BLE001
            U.log(f"  ! AJO page {page}: {e}")
        time.sleep(1)
    today = dt.date.today()
    fetched = 0
    out = []
    for aid, (inst, title, pages) in seen.items():
        c = cache.get(aid)
        if not c or (today - dt.date.fromisoformat(c.get("fetched", "2000-01-01"))).days >= AJO_REFRESH_DAYS:
            try:
                cache[aid] = c = ajo_detail(aid)
                fetched += 1
                time.sleep(1)
            except Exception as e:  # noqa: BLE001
                U.log(f"  ! AJO ad {aid}: {e}")
                if not c:
                    continue
        body = c["text"]
        job = {
            "id": f"ajo:{aid}", "source": "AJO",
            "title": c["title"] or title, "institution": inst, "region": c["location"],
            "ranks": [c["type"]] if c["type"] else [], "fields": [AJO_PAGES[p] for p in sorted(pages)] + c["subjects"][:8],
            "experiments": [], "deadline": c["deadline"], "ends": c["ends"], "posted": c["posted"],
            "url": f"https://academicjobsonline.org/ajo/jobs/{aid}",
            "apply": c["apply"] or (f"https://academicjobsonline.org/ajo/jobs/{aid}/apply" if not c["outside"] else f"https://academicjobsonline.org/ajo/jobs/{aid}"),
            "contact": "", "summary": summary(body),
        }
        job["_body"] = body
        enrich(job, body)
        if STUDENT.search(c["type"] or "") or STUDENT_TITLE.search(job["title"]):
            continue  # PhD studentships, master's and internships: not for you
        if pages <= BROAD and not (set(job["areas"]) & {"flavor", "eft", "collider", "neutrino", "cosmo"} or job["why"]
                                   or any(HEP_SUBJECT.search(x) for x in c["subjects"])):
            continue  # only on the broad Physics page and not in your field
        out.append(job)
    for k in [k for k in cache if k not in seen]:  # ads no longer listed
        cache.pop(k)
    cf.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")))
    U.log(f"  AcademicJobsOnline: {len(out)} ads from your disciplines ({len(seen)} listed, {fetched} ad pages read)")
    return out


# ---------------------------------------------------------------- recommendation letters
_NUM = r"(one|two|three|four|five|1|2|3|4|5)(?:\s+or\s+more)?"
_EMAIL = r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"


def _count(t):
    m = re.search(_NUM + r"\s+(?:\w+\s+){0,2}(?:reference|recommendation|referee)\s*letters?", t, re.I) or \
        re.search(r"(?:reference|recommendation)\s*letters?\s*\(?(?:from\s+)?" + _NUM, t, re.I)
    if not m:
        return ""
    w = m.group(1).lower()
    return {"one": "1", "two": "2", "three": "3", "four": "4", "five": "5"}.get(w, w) + ("+" if "or more" in m.group(0).lower() else "")


def letters_from_text(t):
    """How letters are submitted, read from the ad: email / Interfolio / institute portal / not stated."""
    n = _count(t)
    low = t.lower()
    if "interfolio" in low:
        return {"via": "interfolio", "detail": "via Interfolio", "n": n}
    if re.search(r"letters?.{0,40}(may|will)\s+be\s+(requested|solicited|asked for)|(names?|contact (details|information)) (and (e-?mail|contact)[^.]{0,30})?of\s+(two|three|four|2|3|4)?\s*(referees|references|recommenders)|"
                 r"(referees|references) will be contacted|we will contact (the |your )?referees", t, re.I):
        return {"via": "request", "detail": "give referee names; letters requested later", "n": n}
    for m in re.finditer(r"(letters?|referees?|recommendation)", t, re.I):
        win = t[max(0, m.start() - 250): m.end() + 250]
        e = re.search(_EMAIL, win)
        if e and re.search(r"enquir|inquir|questions?", t[max(0, e.start() + max(0, m.start() - 250) - 80): e.start() + max(0, m.start() - 250)], re.I):
            continue  # an address for questions, not for letters
        if e and re.search(r"(send|sent|e-?mail|directly|submit|arrange)", win, re.I):
            return {"via": "email", "detail": "by e-mail to " + e.group(0).rstrip("."), "n": n}
    if re.search(r"(referees?|recommenders?|reference writers?)\s+(will|would)\s+(be\s+)?(contacted|asked|invited|receive|get)|"
                 r"(automatically|an?\s+e-?mail)\s+.{0,60}(referees?|recommenders?)|letters?.{0,80}(upload|submit).{0,60}(portal|online|system|website|platform)|"
                 r"(portal|online system|application system).{0,120}(referee|reference|recommendation)", t, re.I):
        return {"via": "portal", "detail": "referees upload via the institute's portal", "n": n}
    if n or re.search(r"(reference|recommendation)\s*letters?", t, re.I):
        return {"via": "check", "detail": "letters required: see the ad for how", "n": n}
    return {"via": "check", "detail": "not stated in the ad", "n": ""}


def letters_from_ajo(page):
    t = re.sub(r"\s+", " ", page)
    m = re.search(r"Application Materials Required:(.{0,700})", t)
    sec = m.group(1) if m else ""
    if re.search(r"reference letters?\s*\(to be submitted online by the reference writers on this site", sec, re.I):
        return {"via": "ajo", "detail": "reference writers upload on AJO", "n": _count(sec)}
    if "not accepting applications for this job through" in t:
        d = letters_from_text(t)
        if d["via"] == "check":
            d["detail"] = "apply outside AJO: see the ad"
        return d
    return letters_from_text(sec + " " + t)


def ajo_letters(aid):
    """Letters info from the cached AJO ad (filled by ajo_jobs)."""
    pdir = my_profile.PRIVATE_DIR
    cf = pdir / "jobs_ajo_cache.json"
    if not hasattr(ajo_letters, "_c"):
        ajo_letters._c = json.loads(cf.read_text()) if cf.exists() else {}
    c = ajo_letters._c.get(aid)
    if not c:
        return None
    t = c.get("materials", "") + " " + ("We are not accepting applications for this job through AcademicJobsOnline. " if c.get("outside") else "") + c.get("text", "")
    return letters_from_ajo(t)


def ajo_page(aid, cache):
    """Letters info of an AJO ad. The cache keeps the relevant text of each page (not the verdict),
    so better rules apply to every job at the next run without fetching the page again."""
    if not isinstance(cache.get(aid), str):
        try:
            raw = ajo_get(f"https://academicjobsonline.org/ajo/jobs/{aid}")
            t = re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", raw)))
            m = re.search(r"Application Materials Required:.{0,700}", t)
            bits = [m.group(0)] if m else []
            bits += [x for x in re.split(r"(?<=[.!?])\s+", t) if re.search(r"letter|referee|reference|recommend|not accepting|apply at|e-?mail", x, re.I) and len(x) < 600]
            cache[aid] = " ".join(dict.fromkeys(bits))[:4000]
            time.sleep(1)
        except Exception as e:  # noqa: BLE001
            U.log(f"  ! AJO page {aid}: {e}")
            return None
    return letters_from_ajo(cache[aid])


def add_letters(jobs, pdir):
    cf = pdir / "jobs_letters_cache.json"
    cache = json.loads(cf.read_text()) if cf.exists() else {}
    for j in jobs:
        m = re.search(r"academicjobsonline\.org/ajo/jobs/(\d+)", " ".join([j.get("apply", ""), j.get("ajo", ""), j.get("url", "")]))
        aid = j["id"][4:] if j["id"].startswith("ajo:") else (m.group(1) if m else None)
        info = (ajo_letters(aid) or ajo_page(aid, cache)) if aid else None
        j["letters"] = info or letters_from_text(j.get("_body", "") or j.get("summary", ""))
        j.pop("_body", None)
    cf.write_text(json.dumps(cache, separators=(",", ":")))
    c = {}
    for j in jobs:
        c[j["letters"]["via"]] = c.get(j["letters"]["via"], 0) + 1
    U.log(f"  letters: {c}")


def main():
    pdir = my_profile.PRIVATE_DIR
    if not pdir:
        U.log("jobs: no private directory, skipped")
        return
    f = pdir / "jobs.json"
    prev = json.loads(f.read_text()) if f.exists() else {}
    old = {j["id"]: j for j in prev.get("jobs", [])}
    now = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    sources = prev.get("sources", {})
    today = dt.date.today()
    fresh = {}
    failed = []
    for fetch in (inspire_jobs, ajo_jobs):
        src = "INSPIRE" if fetch is inspire_jobs else "AJO"
        try:
            got = list(fetch())
            sources[src] = {"ok": now, "count": len(got), "tried": now}
            for j in got:
                j["first_seen"] = old.get(j["id"], {}).get("first_seen") or today.isoformat()
                fresh[j["id"]] = j
        except Exception as e:  # noqa: BLE001 - keep the previous list for this source
            U.log(f"  ! {fetch.__name__} failed: {e}")
            failed.append(f"{src}: {e}"[:200])
            sources[src] = {**sources.get(src, {}), "tried": now, "error": str(e)[:200]}
            fresh.update({k: v for k, v in old.items() if v["source"] == src})
    # AJO ads leave the feed after a while: keep them until the deadline (or end date) has passed
    for k, j in old.items():
        if k in fresh or j["source"] != "AJO":
            continue
        last = j.get("deadline") or j.get("ends") or ""
        if last and dt.date.fromisoformat(last) + dt.timedelta(days=KEEP_AFTER_DEADLINE) >= today:
            fresh[k] = j
    # the same ad on INSPIRE and on AcademicJobsOnline: keep one card with both links
    for j in list(fresh.values()):
        if j["source"] != "INSPIRE":
            continue
        m = re.search(r"academicjobsonline\.org/ajo/jobs/(\d+)", j.get("apply", "") + " " + j.get("summary", ""))
        if m and f"ajo:{m.group(1)}" in fresh:
            a = fresh.pop(f"ajo:{m.group(1)}")
            j["ajo"] = a["url"]
            j["fields"] = sorted(set(j["fields"]) | set(a["fields"]))
            if not j.get("deadline"):
                j["deadline"] = a.get("deadline", "")
    jobs = sorted(fresh.values(), key=lambda j: (j.get("deadline") or "9999", j["title"]))
    add_letters(jobs, pdir)
    f.write_text(json.dumps({"updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
                             "failed": failed, "sources": sources, "jobs": jobs}, ensure_ascii=False, separators=(",", ":")))
    hl = sum(1 for j in jobs if set(j["areas"]) & {"flavor", "eft", "collider", "neutrino", "cosmo"})
    U.log(f"jobs: {len(jobs)} jobs ({hl} in your areas) -> {f}")
    if failed:  # the workflow turns this into a failed run, so GitHub emails the owner
        import os
        if os.environ.get("PROBLEMS_FILE"):
            with open(os.environ["PROBLEMS_FILE"], "a") as pf:
                pf.write("Jobs source not reachable (previous ads kept): " + "; ".join(failed) + "\n")
        raise SystemExit(1)


if __name__ == "__main__":
    main()
