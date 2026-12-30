"""Tags that caught too much or too little (fix 10). Each case is modelled on a 2026 listing."""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from classify import classify

BSLL, BSNN, KAON, INCL = "b → s ℓℓ / R(K)", "b → sνν̄ / B → Kνν̄", "Kaon physics", "Inclusive B decays / heavy-quark expansion"
IND, G2, ADM, GEO = "Indirect detection & signals", "Muon g-2", "Anomalous dimensions (ADM)", "Geometric SMEFT & field-space geometry"
LFV, HQ, LLM, DARK = "Lepton flavor violation", "HQET / NRQCD / SCET", "LLMs & AI agents", "Dark photons & dark sectors"


def subs(title, abstract):
    return classify(title, abstract, [], "")[2]


# --- too loose
def test_x3872_to_jpsi_mumu_is_not_b_to_s_ll():
    assert BSLL not in subs("Observation of the decay $χ_{c1}(3872)\\rightarrow J/ψμ^+μ^-$",
                            "The decay of the exotic state to $J/ψμ^+μ^-$ is observed in proton-proton collisions with the LHCb detector; quarkonium.")


def test_top_fcnc_with_muon_pair_is_not_b_to_s_ll():
    assert BSLL not in subs("Top quark FCNC in Randall-Sundrum models: post-LHC allowed rates",
                            "We study $t\\to c Z$ with $Z\\to μ^+ μ^-$ and flavour-changing top couplings at $e^+e^-$ colliders.")


def test_b_to_k_mumu_still_b_to_s_ll():
    assert BSLL in subs("Angular analysis of $B^0\\to K^{*0}μ^+μ^-$", "We measure the flavour-changing neutral-current decay $B^0\\to K^{*0}μ^+μ^-$ and $R_K$.")


def test_bare_kaon_in_heavy_ion_paper_is_not_kaon_physics():
    assert KAON not in subs("Space-time evolution of particle emission in p-Pb collisions",
                            "Femtoscopic correlations of pion and kaon pairs measure the source size; flavour dependence of strangeness production.")


def test_rare_kaon_decay_still_kaon_physics():
    assert KAON in subs("$K^+\\to\\pi^+\\nu\\bar\\nu$ at NA62 and new physics", "Rare kaon decays probe flavour-changing neutral currents.")


def test_inclusive_tau_decays_are_not_inclusive_b():
    assert INCL not in subs("First-principle evaluation of inclusive hadronic $τ$ decays in QCD+QED",
                            "We compute inclusive hadronic tau decays and $|V_{us}|$ on the lattice; CKM flavour physics.")


def test_inclusive_b_to_xs_gamma_still_inclusive_b():
    assert INCL in subs("The photon-energy spectrum in $B\\to X_sγ$ to N$^3$LO", "Inclusive radiative $B$ decays and the heavy-quark expansion.")


def test_gamma_ray_burst_is_not_indirect_detection():
    assert IND not in subs("Lorentz invariance violation from gamma-ray bursts",
                           "Time delays of photons from gamma-ray bursts constrain quantum gravity; cosmology and dark energy.")


def test_dm_gamma_rays_still_indirect_detection():
    assert IND in subs("Probing super-heavy dark matter with ultra-high-energy gamma rays",
                       "Dark matter decay produces gamma-ray fluxes; we set limits on the dark matter lifetime.")


def test_electron_anomalous_moment_alone_is_not_muon_g2():
    assert G2 not in subs("Light-by-light scattering in strong laser fields",
                          "Photon-photon light-by-light scattering and the electron anomalous magnetic moment in QED; flavour.")


def test_muon_g2_unicode_minus_tagged():
    assert G2 in subs("Muon g−2 and leptoquarks", "The muon anomalous magnetic moment and lepton flavour.")


def test_asymmetric_dark_matter_is_not_anomalous_dimension():
    assert ADM not in subs("Asymmetric Dark Matter from Low-Scale Spontaneous Leptogenesis",
                           "Asymmetric dark matter (ADM) shares the baryon asymmetry; effective field theory and Wilson coefficients.")


def test_operator_anomalous_dimension_still_adm():
    assert ADM in subs("Two-loop anomalous dimensions of four-fermion operators in the SMEFT",
                       "We compute the anomalous dimension matrix of dimension-six operators; effective field theory.")


def test_inflation_field_space_is_not_geo_smeft():
    assert GEO not in subs("Cosmological gravitational particle production in multifield inflation",
                           "Field-space curvature affects reheating; effective field theory of inflation and dark matter.")


def test_geo_smeft_still_tagged():
    assert GEO in subs("Automate the geometric SMEFT at dimension eight", "Field-space geometry of the SMEFT; effective field theory.")


# --- missing
def test_charged_b_to_k_nunu_tagged():
    assert BSNN in subs("Belle II evidence for $B^+\\to K^+ν\\barν$", "The flavour-changing neutral-current decay $B^+\\to K^+ν\\barν$ and new physics.")


def test_unicode_mu_to_e_gamma_is_lfv_even_in_neutrino_paper():
    assert LFV in subs("Low-scale seesaw and $μ\\to eγ$", "Heavy neutral leptons in the type-I seesaw predict $μ\\to eγ$ and $μ\\to 3e$; neutrino masses and oscillations.")


def test_nonrelativistic_qcd_unhyphenated_is_hqet_nrqcd():
    assert HQ in subs("Fragmentation functions for gluon into $P$-wave $B_c$ mesons",
                      "Within nonrelativistic QCD factorisation we compute fragmentation; effective field theory.")


def test_llm_agent_paper_in_collider_area_tagged():
    assert LLM in subs("MadAgents: LLM agents for event generation at the LHC",
                       "We build agentic large language model workflows for LHC collider simulation and Higgs analyses.")


def test_dark_shower_paper_gets_dark_sector():
    assert DARK in subs("Probing dark showers through the electroweak portal",
                        "Dark QCD with dark showers and hidden valley signatures at the LHC collider; Higgs and Z decays.")


# --- found by comparing old and new rules on 21,163 papers from 2024-2026
def test_bs_to_k_ell_nu_is_not_b_to_s_ll():
    assert BSLL not in subs("$B_s \\to K\\ellν$ form factors from lattice QCD", "Semileptonic $B_s\\to K\\ell\\nu$ decays and $|V_{ub}|$; flavour physics.")


def test_lambda_b_to_lambda_mumu_is_b_to_s_ll():
    assert BSLL in subs("Transition form factors of the $Λ_b \\rightarrow Λ(1520)$ in QCD light-cone sum rules",
                        "We compute form factors for the rare decay $Λ_b\\toΛ(1520)μ^+μ^-$, a flavour-changing neutral current.")


def test_four_loop_operator_mixing_is_adm():
    assert ADM in subs("Four-loop QCD mixing of current-current operators",
                       "We calculate the anomalous dimension of the $|ΔS| = 1$ current-current operators in the weak effective theory.")


def test_higgs_field_space_geometry_is_geo_smeft():
    assert GEO in subs("Fermi Geometry of the Higgs Sector", "We develop the field space geometry of the Higgs sector in effective field theory.")


def test_mentioning_an_ai_assistant_is_not_an_llm_paper():
    assert LLM not in subs("Resummation of the C-Parameter Sudakov Shoulder Using Effective Field Theory",
                           "We resum large logarithms with SCET; parts of the algebra were checked with an AI assistant. Machine learning is not used.")


def test_lambda_b_to_lambda_c_ell_nu_is_not_b_to_s_ll():
    assert BSLL not in subs("Probing new $C\\!P$-violating sources in $Λ_b\\toΛ_c\\ell^-\\barν_\\ell$", "Semileptonic $Λ_b\\toΛ_c\\ell^-\\barν$ decays and $R(Λ_c)$; flavour.")


def test_overline_b0_to_kstar_mumu_is_b_to_s_ll():
    assert BSLL in subs("$C\\!P$ violation analysis of local and nonlocal amplitudes in the $\\overline{B}^0 \\to \\overline{K}^{*0}μ^+μ^-$ decay",
                        "Flavour-changing neutral current decay of $\\overline{B}^0$ mesons.")


def test_xi_b_fcnc_with_dileptons_is_b_to_s_ll():
    assert BSLL in subs("Semileptonic neutral current decays of $Ξ_b$ with dileptons or dineutrinos",
                        "We analyse semileptonic $Ξ_b$ decays mediated by flavor-changing neutral currents ($b\\to s$ and $b\\to d$) with dilepton or dineutrino final states.")


def test_lambda_c_subdecay_is_not_b_to_s_ll():
    assert BSLL not in subs("Probing new $C\\!P$-violating sources in $Λ_b\\toΛ_c\\ell^-\\barν_\\ell$",
                            "We compare the angular distributions of $Λ_b\\toΛ_c(\\toΛπ)\\ell^-\\barν_\\ell$ and $\\bar B\\to D^*\\ell\\barν$ in $b\\to c\\ell\\barν$ transitions.")


def test_r_k_naming_a_charmonium_ratio_is_not_b_to_s_ll():
    assert BSLL not in subs("Study of $χ_{c1}(3872) \\to J/ψγ$ and search for $χ_{c1}(3872)\\toψ(2S)γ$",
                            "We measure the ratio of branching fractions $R_K=\\mathcal{B}(B^0\\toχ_{c1}(3872)K^0)/\\mathcal{B}(B^+\\toχ_{c1}(3872)K^+)$.")


def test_r_k_lepton_universality_still_b_to_s_ll():
    assert BSLL in subs("Test of lepton universality with $R_K$", "We measure $R_K$ and $R_{K^*}$ in $B\\to K\\ell^+\\ell^-$ decays.")
