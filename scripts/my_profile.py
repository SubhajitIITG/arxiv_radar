"""
Personal research profile, used for the "My radar" page and the "For you" match score.

Built from the research statement of S. Kala and the hep-ph INSPIRE records of
S. Kala and S. Nandi (IIT Guwahati).  Edit freely:

  CLUSTERS        research themes: (label, weight, [regex patterns])
                  {...} marks a case-sensitive fragment, everything else ignores case.
  WATCH_AUTHORS   arXiv author names to follow (exact "First Last" as arXiv prints it)
  TRACKED_PAPERS  arXiv ids whose new citations are listed under "Citing your work".
                  New papers by GROUP_AUTHORS are added automatically.
"""

CLUSTERS = [
    ("SMEFT / LEFT & Wilson coefficients", 2.0, [
        r"{SMEFT}|standard model effective (field )?theory",
        r"{\bLEFT\b}|{\bWET\b}|low[-\s]energy effective (field )?theory|weak effective (field )?theory",
        r"Wilson coefficients?",
        r"dimension[-\s](six|6)|\bdim-?6\b|higher[-\s]dimension(al)? operators?",
    ]),
    ("Rare decays, meson mixing & LFV", 1.5, [
        r"b\s*(\\to|\\rightarrow|→|->)\s*[sd]\s*(\\ell|ℓ|\\mu|μ|l\b|e\b|\\gamma|γ)|{R_\{?K}",
        r"({B_?s?}|{K}|{D}|neutral[-\s]meson)[-\s](anti-?meson )?mixing|\\Delta\s*F\s*=\s*2|\\Delta M_\{?[sd]",
        r"lepton[-\s]flavou?r[-\s]violat|{\bc?LFV\b}|\\mu\s*(\\to|→)\s*e\s*(\\gamma|γ|conversion)",
        r"rare (B|K|D|kaon|meson|top) decays?|{FCNC}",
    ]),
    ("Top-quark SMEFT & top FCNC", 3.0, [
        r"top[-\s]quarks?.{0,80}({SMEFT}|effective|anomalous|{FCNC}|flavou?r[-\s]changing|couplings?|operators?)",
        r"({SMEFT}|effective|anomalous|{FCNC}|flavou?r[-\s]changing).{0,80}top[-\s]quarks?",
        r"\bt\s*(\\to|\\rightarrow|→|->)\s*[qcu]\s*(\\gamma|γ|{Z}|g\b|h\b|{H})",
        r"{Wtb}|W\s*t\s*b (vertex|couplings?)|anomalous (Wtb|top)|top FCNC|{tqZ}|{tq\\gamma}|{tqh}",
        r"four[-\s]fermion.{0,60}top|top.{0,60}four[-\s]fermion|{2t2\\ell}|{2q2\\ell}",
    ]),
    ("EDMs & CP-violating operators", 3.0, [
        r"electric dipole moments?|{\bEDMs?\b}",
        r"Barr-?Zee|Weinberg (three-gluon )?operator|chromo-?electric dipole|{CEDMs?}",
        r"CP[-\s]violat.{0,60}({SMEFT}|effective|operators?|Wilson|dipole|Yukawa)",
        r"complex Wilson coefficients?|imaginary parts? of (the )?Wilson",
    ]),
    ("Dark-matter EFT (DSMEFT)", 3.0, [
        r"dark[-\s]matter effective (field )?theor|{DM ?EFT}|dark ?{SMEFT}|{DSMEFT}|{\\chi ?SMEFT}",
        r"effective (operators?|interactions?|couplings?).{0,60}dark (matter|fermions?|sector)",
        r"dark (matter|fermions?|sector).{0,60}effective (operators?|interactions?|field)",
        r"(singlet|Dirac|Majorana|scalar|vector) (fermion |fermionic )?dark matter.{0,80}(operators?|effective|EFT)",
    ]),
    ("Invisible & light dark states in meson decays", 2.5, [
        r"{B}\s*(\\to|\\rightarrow|→|->)\s*K\^?\{?\(?\*?\)?\}?\s*(\\nu|ν|\\chi|χ|inv|missing|E_?\{?miss)",
        r"{K}\^?\{?\+?\}?\s*(\\to|\\rightarrow|→|->)\s*\\?pi\^?\{?\+?\}?\s*(\\nu|ν|\\chi|χ|inv|X)",
        r"invisible (fermions?|particles?|decays?|states?|final states?)|{X_\{?\\?(rm )?inv}|{X_\{?\\text\{inv}",
        r"light (dark|invisible|new) (fermions?|particles?|states?|scalars?|sector).{0,80}(meson|{B}|{K}|decays?)",
        r"b\s*(\\to|→|->)\s*s\s*(\\nu|ν)|missing energy.{0,40}(B|K) (meson|decay)",
    ]),
    ("Anomalous dimensions, matching & multiloop EFT", 2.5, [
        r"anomalous[-\s]dimension.{0,80}(operators?|{SMEFT}|{LEFT}|{EFT}|Wilson|effective)|(operators?|{SMEFT}|{LEFT}|{EFT}|Wilson|effective).{0,80}anomalous[-\s]dimension",
        r"(two|three|multi)-?loop.{0,50}(running|matching|renormali[sz]|anomalous|{RGE})",
        r"one-loop (matching|running|renormali[sz]ation)|background[-\s]field method",
        r"on-shell (renormali[sz]ation|methods?|amplitudes?)|unitarity cuts?|form factors? of operators",
        r"operator bas[ie]s|Green'?s basis|redundant operators|field redefinitions?",
        r"dimension[-\s](eight|8)|\bdim-?8\b",
    ]),
    ("|V_cb|, |V_ub| & semileptonic b decays", 2.5, [
        r"V_\{?[cu]b\}?|\|V_\{?[cu]b",
        r"inclusive.{0,40}(semileptonic|{B}\s*(\\to|→)|b\s*(\\to|→)\s*[cu])|{B}\s*(\\to|\\rightarrow|→|->)\s*X_\{?[cus]",
        r"heavy[-\s]quark expansion|{HQE}|kinetic scheme|1/m_\{?b\}?\^?\{?[23]|{OPE}.{0,40}(B|semileptonic)",
        r"(lepton[-\s]energy|hadronic[-\s]mass|q\^?2) moments",
        r"{B}\s*(\\to|\\rightarrow|→|->)\s*\\?(bar)?\{?D\}?\^?\{?\(?\*?\)?\}?\s*(\\ell|ℓ|\\tau|τ|l\b|\\mu|e\b)|b\s*(\\to|→|->)\s*c\s*(\\ell|ℓ|\\tau|τ)",
        r"{B}\s*(\\to|\\rightarrow|→|->)\s*\\?(pi|rho|π|ρ)\s*(\\ell|ℓ|l\b)|b\s*(\\to|→|->)\s*u\s*(\\ell|ℓ)",
    ]),
    ("B_c & Λ_b decays, form factors, LCSR", 2.0, [
        r"{B_\{?c}|{B_c\^}|\\Lambda_\{?b|Λ_?b|{Lambda_b}",
        r"light[-\s]cone sum rules?|{LCSR}|distribution amplitudes?.{0,40}({B}|meson)|inverse moment",
        r"form factors?.{0,60}(lattice|{B}|{D}|semileptonic|heavy)|(lattice|semileptonic|heavy).{0,60}form factors?",
        r"angular (observables|distributions?|analysis)|polari[sz]ation fractions?",
    ]),
    ("B-physics measurements (LHCb, Belle II)", 7.0, [  # one hit = "for you"
        r"({LHCb}|{Belle}|{BaBar}|{CMS}).{0,250}({B}\b|{B_\{?[sc]}|{B\^}|\\bar\{?B|\\Lambda_\{?b|Λ_?b|b[-\s]hadron|beauty|bottom)",
        r"({B}\b|{B_\{?[sc]}|{B\^}|\\bar\{?B|\\Lambda_\{?b|Λ_?b|b[-\s]hadron).{0,250}({LHCb}|{Belle}|{BaBar})",
    ]),
    ("Global fits & precision constraints", 1.5, [
        r"global (fit|analysis|analyses|\\chi|χ)|{\\chi\^2} (fit|analysis)",
        r"electroweak precision|{EWPO}|oblique parameters|{\bSTU\b}|Higgs signal strengths?",
        r"flavou?r (and|,) electroweak|low-energy (and|,) (electroweak|collider)|indirect (constraints|bounds)",
    ]),
    ("Future colliders (FCC-ee, muon collider, ILC, MUonE)", 1.5, [
        r"{FCC-?ee}|{FCC}|{CEPC}|{\bILC\b}|{CLIC}|muon collider|{MUonE}|{HL-LHC}|Tera-?Z|{Belle II} upgrade",
    ]),
    ("Thermal EFT & electroweak baryogenesis", 2.5, [
        r"dimensional reduction|high-temperature effective|\(?3[dD]\)?\s*(EFT|effective)|thermal (effective|field theory|resummation|masses)|bubble nucleation rate",
        r"electroweak baryogenesis|CP[-\s]violat.{0,80}baryogenesis|baryogenesis.{0,80}({SMEFT}|effective|CP)",
        r"(strong )?first[-\s]order electroweak phase transition|{SMEFT}.{0,60}phase transition|phase transition.{0,60}{SMEFT}",
    ]),
    ("Neutrino EFT, νSMEFT & right-handed neutrinos", 2.0, [
        r"νSMEFT|{\\nu ?SMEFT}|{N_\{?R\}? ?SMEFT}|{\\nu ?LEFT}",
        r"right-handed neutrinos?.{0,80}(effective|operators?|{EFT})|(effective|operators?|{EFT}).{0,80}right-handed neutrinos?",
        r"neutrinos?.{0,50}({SMEFT}|{LEFT}|effective field theor)|({SMEFT}|{LEFT}|effective field theor).{0,50}neutrinos?",
        r"non-?standard (neutrino )?interactions?|{\bNSIs?\b}|{CEvNS}|coherent elastic neutrino",
    ]),
    ("Cosmology of EFT couplings (N_eff, BBN)", 1.5, [
        r"{N_\{?\\?(rm\s*|mathrm\{)?eff}|{\bBBN\b}|big[-\s]bang nucleosynthesis|{\\Delta N_}",
    ]),
    ("ALPs & light mediators in flavor", 1.5, [
        r"(axion-like|{\bALPs?\b}).{0,80}({B}|{K}|flavou?r|g\s*-\s*2|meson)",
        r"light (mediators?|scalars?|spin-0|vector).{0,60}(flavou?r|{B}|{K}|meson|g\s*-\s*2)",
        r"simplified (dark matter )?models?.{0,60}(flavou?r|electroweak)",
    ]),
]

# Score needed for a paper to count as "for you"
MATCH_THRESHOLD = 3.5

# People to follow (as arXiv prints the name).  Papers by them get a badge and
# appear under "From people you follow".
WATCH_AUTHORS = [
    # group (from INSPIRE co-author lists)
    "Subhajit Kala", "Soumitra Nandi", "Lipika Kolay", "Aritra Biswas", "Ipsita Ray",
    "Shantanu Sahoo", "Utsab Dey", "Lopamudra Mukherjee", "Sunando Kumar Patra",
    "Sonakshi Saha", "Ria Sain", "Abhik Sarkar", "Amir Subba",
    # frequent collaborators (add competitors / people you follow here)
    "Paolo Gambino", "Bernat Capdevila", "Anirban Kundu", "Debajyoti Choudhury",
]
# INSPIRE author identifiers (BAI).  All their papers are tracked for new citations,
# so new publications are picked up automatically.
#   Subhajit.Kala.1 -> https://inspirehep.net/authors/2704894
#   S.Nandi.3       -> Soumitra Nandi (IIT Guwahati)
INSPIRE_AUTHORS = ["Subhajit.Kala.1", "S.Nandi.3"]
# arXiv names of the group (self-citation flag + auto-tracking from the arXiv feed).
GROUP_AUTHORS = ["Subhajit Kala", "Soumitra Nandi"]

# Extra papers to track in addition to INSPIRE_AUTHORS (arXiv ids).
TRACKED_PAPERS = [
    # S. Kala
    "2609.36019", "2609.11914", "2608.27183", "2602.10201", "2505.07926",
    # S. Nandi group
    "2609.26886", "2609.11840", "2607.05527", "2606.24865", "2606.21642", "2602.02399",
    "2601.05324", "2509.19445", "2503.15609", "2503.01693", "2403.20303", "2403.12155",
    "2312.14872", "2311.00758", "2308.07033", "2305.11855", "2212.02528", "2208.14463",
    "2111.01176", "2105.01732", "2104.03947", "2103.01809", "2102.03343",
]
CITING_DAYS = 120  # how far back "Citing your work" looks
