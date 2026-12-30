"""A new arXiv version refreshes the stored title, abstract and categories (fix 11)."""
import sys, pathlib, json
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
import update as U


def _setup(tmp_path, monkeypatch):
    monkeypatch.setattr(U, "PAPERS", tmp_path / "papers")
    monkeypatch.setattr(U, "OTHER", tmp_path / "other")


def _paper(**k):
    p = {"id": "2611.01234", "title": "Old title", "abstract": "Gravitational lensing of galaxies.", "authors": ["A. Author"],
         "date": "2026-11-03", "ts": "2026-11-03T10:00:00Z", "updated": "2026-11-03", "primary": "astro-ph.CO",
         "cats": ["astro-ph.CO"], "journal": "", "doi": "", "comment": ""}
    p.update(k)
    return p


def test_new_version_refreshes_title_and_keeps_citations(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    old, _ = U.enrich(_paper(title="Lepton flavour universality in $B\\to K\\mu\\mu$",
                             abstract="We study $R_K$ and $b\\to s\\ell\\ell$ anomalies in the flavour sector.", primary="hep-ph", cats=["hep-ph"]))
    old.update(cites=12, listed="2026-11-04")
    U.save_month("2026-11", {old["id"]: old})
    new = _paper(title="Lepton flavour universality in $B\\to K^*\\mu\\mu$ (revised)",
                 abstract="We study $R_K$ and $R_{K^*}$ and $b\\to s\\ell\\ell$ anomalies in the flavour sector.",
                 primary="hep-ph", cats=["hep-ph", "hep-ex"], updated="2026-12-20", version=2)
    assert U.refresh_stored([new]) == 1
    got = U.load_month("2026-11")[old["id"]]
    assert got["title"].endswith("(revised)") and got["cats"] == ["hep-ph", "hep-ex"] and got["version"] == 2
    assert got["cites"] == 12 and got["listed"] == "2026-11-04" and got["date"] == "2026-11-03"


def test_new_version_moves_paper_that_left_the_areas(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    old, ok = U.enrich(_paper(title="Lepton flavour universality in $B\\to K\\mu\\mu$",
                              abstract="We study $R_K$ and $b\\to s\\ell\\ell$ anomalies in the flavour sector.", primary="hep-ph", cats=["hep-ph"]))
    assert ok
    U.save_month("2026-11", {old["id"]: old})
    U.refresh_stored([_paper(updated="2026-12-20", version=2)])  # rewritten as an astrophysics paper
    assert old["id"] not in U.load_month("2026-11") and old["id"] in U.load_month("2026-11", U.OTHER)


def test_unknown_paper_is_ignored(tmp_path, monkeypatch):
    _setup(tmp_path, monkeypatch)
    assert U.refresh_stored([_paper(id="2611.09999", version=2)]) == 0
