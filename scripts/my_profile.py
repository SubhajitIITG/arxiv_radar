"""
Personal research profile, used for the "For you" match score, "Cited you" and People.

The profile itself is PRIVATE: it lives in the private repository (SubhajitIITG/arxiv_radar_library)
as private/profile.json and is edited from the website's Admin page. This module only loads it.

Where it is looked for (first match wins):
  $RADAR_PRIVATE/profile.json                 (set by the GitHub workflow)
  ./private_repo/private/profile.json         (workflow checkout)
  ../arxiv_radar_library/private/profile.json (local clone next to this repo)
Without it the pipeline still runs, but nothing is personal (no "For you" scores).
"""
import json
import os
import pathlib

_ROOT = pathlib.Path(__file__).resolve().parent.parent
_CANDIDATES = [pathlib.Path(os.environ["RADAR_PRIVATE"]) if os.environ.get("RADAR_PRIVATE") else None,
               _ROOT / "private_repo" / "private", _ROOT.parent / "arxiv_radar_library" / "private"]
PRIVATE_DIR = next((d for d in _CANDIDATES if d and (d / "profile.json").exists()), None)
_P = json.loads((PRIVATE_DIR / "profile.json").read_text()) if PRIVATE_DIR else {}

CLUSTERS = [(c["label"], c["weight"], c["patterns"]) for c in _P.get("clusters", [])]
MATCH_THRESHOLD = _P.get("match_threshold", 1e9)
WATCH_AUTHORS = _P.get("watch_authors", [])
INSPIRE_AUTHORS = _P.get("inspire_authors", [])
GROUP_AUTHORS = _P.get("group_authors", [])
TRACKED_PAPERS = _P.get("tracked_papers", [])
CITING_DAYS = _P.get("citing_days", 120)
