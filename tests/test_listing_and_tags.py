"""arXiv listing days (holiday schedule) and flavour tags that misfired (review of 30 Dec 2026)."""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from update import listing_date
from classify import classify


# --- listing days: an arXiv holiday has no 14:00 ET submission deadline
def test_friday_holiday_paper_goes_to_tuesday():  # 2612.42145, submitted on Fri 25 Dec 2026 (holiday)
    assert listing_date("2026-12-25T13:45:30Z") == "2026-12-29"


def test_listing_dated_on_the_holiday_exists():  # Thu 24 Dec before the deadline -> Fri 25 Dec listing
    assert listing_date("2026-12-24T15:00:00Z") == "2026-12-25"


def test_no_monday_listing_after_friday_holiday():  # Thu 24 Dec after the deadline -> Tue 29 Dec
    assert listing_date("2026-12-24T20:00:00Z") == "2026-12-29"


def test_thanksgiving_thursday():
    assert listing_date("2026-11-26T15:00:00Z") == "2026-11-30"


def test_ordinary_weekday():
    assert listing_date("2026-12-22T15:00:00Z") == "2026-12-23"


# --- tags
def subs(title, abstract):
    return classify(title, abstract, [], "")[2]


def test_ratio_of_ds1_decays_is_not_r_d():
    s = subs("Investigating the P-wave DK* molecular interpretation of the D_{s1}(2700)",
             "We compute the ratio $R_{D_{s1}} =\\Gamma(D_{s1}(2700)\\to D^*K)/\\Gamma(D_{s1}(2700)\\to DK)$ and $R_{D_{sJ}(2860)}$.")
    assert "b → c τν / R(D(*))" not in s


def test_r_d_star_still_tagged():
    for a in ["The ratios $R_{D^{(*)}}$ deviate from the SM.", "We revisit R(D*) and $R_D$ in the SMEFT with B meson decays.",
              "Lepton flavour universality in $b\\to c\\tau\\nu$ transitions."]:
        assert "b → c τν / R(D(*))" in subs("Semileptonic B decays", a), a


def test_displaced_dimuon_search_is_not_b_to_s_ll():
    s = subs("Probing dark showers through the electroweak portal at the LHC and in far detectors",
             "We study dark showers at the HL-LHC, complementing constraints from CMS displaced-dimuon searches and Belle II searches for FCNC processes in $B$ decays.")
    assert "b → s ℓℓ / R(K)" not in s


def test_b_to_s_mu_mu_still_tagged():
    for a in ["We analyse $B\\to K^*\\mu^+\\mu^-$ angular observables.", "The decay $B_s\\to\\mu^+\\mu^-$ constrains new physics in B meson decays.",
              "New physics in $b\\to s\\ell\\ell$ transitions and $R_K$."]:
        assert "b → s ℓℓ / R(K)" in subs("Rare B decays", a), a


def test_strong_cp_axion_is_not_flavour():
    cats = classify("A Non-Abelian QCD Axion and CP-violating Cosmic Ribbons",
                    "We explore consequences of a QCD axion whose field space has non-Abelian isometries. Inside the ribbons the axion is pinned near the top of its potential, giving order-one values of the strong CP angle.", [], "")[0]
    assert "flavor" not in cats


def test_dark_shower_collider_paper_is_not_filed_under_flavour_first():
    cats = classify("Probing dark showers through the electroweak portal at the LHC and in far detectors",
                    "We study dark showers from Z exotic decays and heavy vectorlike fermions with displaced vertices and emerging jets at the High-Luminosity LHC, in the CMS muon system and far detectors. "
                    "These searches complement existing constraints from Z and Higgs exotic decays, CMS displaced-dimuon searches, and projected Belle II searches for FCNC processes in $B$ decays.", [], "")[0]
    assert cats and cats[0] != "flavor"


def test_cp_violation_in_b_decays_still_flavour():
    cats = classify("CP violation in charmless B decays", "We measure CP asymmetries in $B^0\\to K^+\\pi^-$ with LHCb data.", [], "")[0]
    assert cats[0] == "flavor"


# --- exact listing days read from arxiv.org/list/<cat>/recent
RECENT = """<dl id='articles'><h3>Tue, 29 Dec 2026 (showing 2 of 2 entries )</h3>
<dt><a name='item1'>[1]</a> <a href ="/abs/2612.45394" title="Abstract" id="2612.45394">arXiv:2612.45394</a></dt>
<dt><a href ="/abs/2612.42145" title="Abstract" id="2612.42145">arXiv:2612.42145</a> (cross-list from hep-th)</dt>
</dl><dl><h3>Fri, 25 Dec 2026 (showing 1 of 1 entries )</h3>
<dt><a href ="/abs/2612.40001" title="Abstract" id="2612.40001">arXiv:2612.40001</a></dt></dl>"""


def test_parse_recent_listing_page():
    from update import parse_recent
    assert parse_recent(RECENT) == {"2612.45394": "2026-12-29", "2612.42145": "2026-12-29", "2612.40001": "2026-12-25"}


def test_r_ds_star_still_tagged():
    assert "b → c τν / R(D(*))" in subs("B_s to D_s^* form factors", "We predict $R(D_s^*)$ and $R_{D_s}$ for $B_s\\to D_s^{(*)}\\ell\\nu$ semileptonic B meson decays.")


def test_lfu_in_bs_phi_ll_still_b_to_s_ll():
    assert "b → s ℓℓ / R(K)" in subs("Test of lepton flavour universality with $B_s^0\\to\\phi\\ell^+\\ell^-$ decays",
                                     "We measure $B_s^0\\to\\phi\\mu^+\\mu^-$ and $B_s^0\\to\\phi e^+e^-$ with LHCb.")


NEW = """<h3>Showing new listings for Wednesday, 30 December 2026</h3>
<h3>New submissions (showing 1 of 1 entries)</h3><dt><a href ="/abs/2612.47001" title="Abstract" id="2612.47001">arXiv:2612.47001</a></dt>
<h3>Cross submissions (showing 1 of 1 entries)</h3><dt><a href ="/abs/2612.46002" title="Abstract" id="2612.46002">arXiv:2612.46002</a></dt>
<h3>Replacement submissions (showing 1 of 1 entries)</h3><dt><a href ="/abs/2401.00001" title="Abstract" id="2401.00001">arXiv:2401.00001</a></dt>"""


def test_parse_new_listing_page_skips_replacements():
    from update import parse_new
    assert parse_new(NEW) == {"2612.47001": "2026-12-30", "2612.46002": "2026-12-30"}


def test_charm_meson_decay_measurement_is_flavour():
    cats = classify("Investigation of the $D^{0} \\rightarrow K_S^{0} \\pi^{0} \\eta$ decays", "Using 20 fb$^{-1}$ of data collected by BESIII we perform an amplitude analysis of $D^0\\to K_S^0\\pi^0\\eta$.", [], "")[0]
    assert "flavor" in cats


def test_listed_papers_missing_from_both_stores(monkeypatch):
    import update as U
    stores = {("2612", "main"): {"2612.00001": {}}, ("2612", "other"): {"2612.00002": {}}, ("2611", "main"): {}, ("2611", "other"): {}}
    monkeypatch.setattr(U, "load_month", lambda m, store=None: stores.get((m[2:4] + m[5:7], "other" if store is U.OTHER else "main"), {}))
    known = {"2612.00001": "2026-12-29", "2612.00002": "2026-12-29", "2612.41469": "2026-12-29", "2611.37986": "2026-12-01"}
    assert U.missing_listed(known) == ["2611.37986", "2612.41469"]
