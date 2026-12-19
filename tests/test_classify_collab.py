"""Experiment tags: only a collaboration's own papers, matched on the whole name."""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from classify import COLLAB, collab_text


def labels(authors, comment=""):
    t = collab_text(authors, comment)
    return [l for l, rx in COLLAB.items() if rx.search(t)]


def test_alice_collaboration_tagged():
    assert labels(["ALICE Collaboration"]) == ["ALICE"]


def test_calice_is_not_alice():
    assert labels(["CALICE Collaboration"]) == []


def test_name_must_start_a_word():
    assert labels(["SuperCMS Collaboration", "XLHCb collaboration"]) == []


def test_on_behalf_of():
    assert labels(["A. Speaker"], "Talk given for the BaBar Collaboration") == ["BaBar"]
