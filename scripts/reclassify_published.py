#!/usr/bin/env python3
"""Re-run the classifier on the journal tracker's stored papers (data/published), keeping journal fields."""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import update as U  # noqa: E402

n = 0
for f in sorted((U.DATA / "published").glob("*.json")):
    out = []
    for p in json.loads(f.read_text()):
        keep = {k: p[k] for k in p}
        q, _ = U.enrich(dict(p))
        for k, v in keep.items():  # journal fields (pub, doi, journal ref, cites) stay as they were
            if k not in ("topics", "scores", "subtopics", "tags", "match", "why", "watch"):
                q[k] = v
        out.append(q)
        n += 1
    f.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
U.log(f"reclassified {n} published papers")
