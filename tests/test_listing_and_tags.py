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


def test_flavour_papers_keep_flavor():
    import json, pathlib
    import classify as C
    fx = json.loads((pathlib.Path(__file__).parent / "fixtures" / "flavour_regress.json").read_text())
    lost = [i for i, p in fx.items() if "flavor" not in C.classify(p["title"], p["abstract"])[1]]
    assert lost == []


def test_decay_arrow_forms():
    import classify as C
    for t in [r"$B^{+}\rightarrow K^{\ast+}\mu^+\mu^-$", r"$\mathrm{B}^0 \to \mathrm{K}^{*0}\mu\mu$", r"$Λ^0_{b}\toΛ^+_{c}μ^{-}\barν$",
              r"$Ξ_b^- \to p K^- K^-$", r"$D^{+}\to γe^{+}ν_e$", r"$K^+\rightarrowπ^+ν\barν$", r"$\bar{B}_{s,d}^{0} \to J/ψμμ$"]:
        assert "flavor" in C.classify("Study of " + t + " decays", "")[1], t
    for t in [r"the limit $D \to 4$", r"as $\tau \to 0$", r"$K \to \infty$"]:
        assert "flavor" not in C.classify("A note on " + t, "")[1], t


def test_decay_rule_false_positives():
    import classify as C
    for t, a in [("Multi-component Dark Matter from an $SU(2)_{D}\\to Z_{3}^{D}$ scenario", ""),
                 ("Mixed freeze-in", "and the decay $S_B\\to S_A S_A$ when allowed."),
                 ("The $S$-wave dip", "while the $K^\\ast\\bar K\\toρπ$ transition peaks."),
                 ("$K(1690)$ signal from COMPASS", "the decay $K(1690) \\to K\\pi\\pi$ is seen."),
                 ("Measurement of the $VH, H\\rightarrow ττ$ process with the ATLAS detector", "with $τ\\rightarrow$ hadrons."),
                 ("Probing a Heavy Dark $Z$ Boson", "on the $Z_{\\rm D} \\to jjX$ and $Z_{\\rm D} \\to e^+e^-$ decay modes"),
                 ("Accessing the Wess-Zumino-Witten term", "a nonvanishing $K \\overline K \\to π^+ π^0 π^-$ amplitude"),
                 ("Inflation in supergravity from field redefinitions", "the Kähler transformation, $K \\rightarrow K + f_2 + \\bar f_2$, is used"),
                 ("Elliptic Flow of Heavy-Flavor Decay Electrons in Au+Au Collisions", "electrons from heavy-flavor hadron decays")]:
        assert "flavor" not in C.classify(t, a)[1], t
    assert "flavor" in C.classify("$τ^- \\to ν_τ M_1 M_2$, with $M_1, M_2$ pseudoscalar mesons", "")[1]


def test_ids_argument_long_list_or_file(tmp_path):
    import update as U
    ids = " ".join(f"2612.{n:05d}" for n in range(47))
    assert len(U.parse_ids(ids)) == 47
    f = tmp_path / "ids.txt"
    f.write_text("2612.00001\n2612.00002,2611.38288\n")
    assert U.parse_ids(str(f)) == ["2612.00001", "2612.00002", "2611.38288"]
    assert U.parse_ids("arXiv:2612.23066v2, 2612.41469") == ["2612.23066", "2612.41469"]


def test_bctaunu_tag_on_doc_examples():
    import json, pathlib
    import classify as C
    fx = json.loads((pathlib.Path(__file__).parent / "fixtures" / "bctaunu.json").read_text())
    wrong = [i for i, p in fx.items() if ("b → c τν / R(D(*))" in C.classify(p["title"], p["abstract"])[2]) != p["bctaunu"]]
    assert wrong == []


def test_rd_ratio_forms():
    import classify as C
    lab = "b → c τν / R(D(*))"
    yes = [r"Indirect bounds on new physics for $R(D^{(*)})$", r"Correlation between $R_{D^{(*)}}$ and top FCNC",
           r"$R(D^{**})$ at LHCb", r"$\mathcal{R}(D)$ and $\mathcal{R}(D^*)$", r"$R(J/\psi)$ anomaly", r"the $R_{J /Ψ}$ anomaly", r"$|V_{cb}|$ and $R(D^\ast)$", r"$R_{D,D^*}$ anomalies", r"$R_{D_{s1}}$ in $B_s$ decays"]
    no = [r"$R_{D^+ K^{*0}}$ in $B_c$ decays", r"$R(D^0,K_{S,L}^{0} ω)$ in $D$ decays", r"$B_s\to K\ell\nu$ decay from lattice QCD"]
    for t in yes:
        assert lab in C.classify("Flavour anomalies: " + t, "B meson decays")[2], t
    for t in no:
        assert lab not in C.classify("Flavour: " + t, "B meson decays")[2], t


# --- listing days from arXiv's catchup pages (fix 11)
def test_parse_catchup_page_new_and_cross_not_replacements():
    from update import parse_catchup
    html = (pathlib.Path(__file__).parent / "fixtures" / "catchup_hep-ph_2026-12-22.html").read_text()
    day, ids = parse_catchup(html)
    assert day == "2026-12-22"
    assert ids[:2] == ["2612.31365", "2612.31428"] and len(ids) == 3
    assert "1811.05466" not in ids  # a replacement keeps its first listing day


def test_parse_catchup_day_without_listing():
    from update import parse_catchup
    assert parse_catchup("<h1>Catchup results for High Energy Physics - Phenomenology on Mon, 28 Dec 2026</h1><p>No updates for this time period.</p>") == ("2026-12-28", [])


def test_catchup_days_to_fetch_skips_weekends_and_done_days():
    import datetime as dt
    from update import catchup_days
    got = catchup_days(dt.date(2026, 12, 30), 10, done={"2026-12-29"})
    assert "2026-12-26" not in got and "2026-12-27" not in got  # weekend
    assert "2026-12-29" not in got and "2026-12-30" not in got  # done, and today is read from the recent page
    assert got[0] == "2026-12-28" and got[-1] == "2026-12-21"
