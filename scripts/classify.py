"""
Rule-based classifier for hep-ph / hep-ex / hep-lat abstracts.

Each research area is a list of (regex, weight) rules.  A paper scores
3x for a hit in the title and 1x for a hit in the abstract; it is assigned
to every area whose score reaches THRESHOLD.  Fine-grained "sub-topics"
(used for the Hot-Topics page) are matched the same way.

Edit the lists below to tune the sorting to your own taste - nothing else
needs to change.
"""
import re

THRESHOLD = 3.0

_SCR = r"(?:\s*[\^_]\s*(?:\{[^{}]{0,12}\}|\\[A-Za-z]+|[^\s{}\\$]))*"
_ARROW = r"\s*(?:\\to|\\rightarrow|\\longrightarrow|→|->)(?!\s*(?:\d|\\infty|∞))"
_NOT_INSIDE = (r"(?<![A-Za-z{_^])(?<!\\bar )(?<!\\bar\{)(?<!\\bar)(?<!\\overline )(?<!\\overline\{)(?<!\\overline)"
               r"(?<!\\rm )(?<!\\rm)(?<!\\mathrm\{)")
_BAR = r"(?:(?<![A-Za-z}*] )(?<![A-Za-z}*])(?:\\bar|\\overline)\s*\{?)?"  # an antiparticle, but not the second of two hadrons  # not a subscript, and not the second hadron of a scattering
DECAY = (_NOT_INSIDE + _BAR + r"(?:\\mathrm\s*\{|\\rm\s*)?(B|K|D)\}?" + _SCR + _ARROW + r"(?!\s*\1\s*[+\-'])"  # not K -> K + f
         + r"|" + _NOT_INSIDE + r"(?:\\Lambda|\\Xi|\\Omega|\\Sigma|Λ|Ξ|Ω|Σ)(?:\s*\^\s*(?:\{[^{}]{0,6}\}|[^\s{}\\$]))?\s*_?\s*\{?\s*[bc]\b\}?" + _SCR + _ARROW)

# (pattern, weight, case_sensitive)
def R(p, w=1.0, cs=False):
    return (re.compile(p if cs else p, 0 if cs else re.I), w)

CATEGORIES = {
    "flavor": {
        "name": "Flavor / B physics",
        "rules": [
            R(r"\bB[_\s^{]*[sdcu+\-0]?\}?[\s-]*mesons?\b", 3, cs=True),
            R(r"\bB[-\s]?physics\b", 3), R(r"\bB[-\s]?factor(y|ies)\b", 3),
            R(r"\b[Bb]\s*(\\to|\\rightarrow|→|->)\s*\(?\s*[scdu]\b", 3),
            R(r"\bB[_{(]?[sdc0+\-]?\}?\)?\s*(\\to|\\rightarrow|→|->)", 3, cs=True),
            R(r"\b(B_?s|B_?c|B\^\+|B\^0|\\bar\{?B)", 2, cs=True),
            R(r"R\(D\^?\(?\*?\)?\)|R_?\{?D\^?\{?\(?\*|R_?\{?K\^?\(?\*?|R_\{?K", 3, cs=True),
            R(r"lepton[-\s]flavou?r[-\s]universality|\bLFU\b", 3),
            R(r"lepton[-\s]flavou?r[-\s]violat|\bc?LFV\b|\\mu\s*(\\to|→)\s*e|mu-to-e|\\tau\s*(\\to|→)\s*\\?mu", 3),
            R(r"\bCKM\b|Cabibbo|unitarity triangle|V_\{?[cu][bsd]\}?|\|V_", 3),
            R(r"flavou?r[-\s](physics|observables?|anomal|violat|changing|structure|puzzle|sector)", 3),
            R(r"\bFCNC\b|flavou?r[-\s]changing neutral", 3),
            R(r"semi-?leptonic", 2), R(r"rare (B|K|D|kaon|meson|decays?)", 2),
            R(r"\bkaons?\b|\bK\s*(\\to|→)\s*\\?pi|\\epsilon_?K|\\varepsilon'?/\\varepsilon|\bK_?L\b", 2),
            R(r"\bD[-\s]?mesons?|\bD\^?0[-\s]?\\?bar|charm (decays?|mixing|meson)|charmed baryons?", 2),
            R(_NOT_INSIDE + r"\bD(_s|_\{s\})?\^?\{?[0+\-]?\}?\s*(\\to|\\rightarrow|→|->)\s*\\?(K|π|pi|η|eta|ω|omega|φ|phi|e|μ|mu|\\ell|ℓ|ρ|rho)", 2.5, cs=True),
            # a decay of a b, c or s hadron or a tau written with an arrow, in the usual TeX and Unicode forms
            # (B^{+}\rightarrow, \mathrm{B}^0 \to, \bar{B}_{s,d}^{0} \to, Λ^0_{b}\to, Ξ_b^- \to, K^+\rightarrow, D^{+}\to, \tau\to)
            (re.compile(DECAY), 3),
            (re.compile(_NOT_INSIDE + r"(?:\\tau|τ)" + _SCR + _ARROW), 1),  # tau decays; in an abstract alone often H -> tau tau
            R(r"(?<![A-Za-z\\])\$?K\$?\s*(mesons?\s+)?[Dd]ecays?\b", 2, cs=True),
            R(r"(purely )?leptonic decays? of (the )?(heavy|charged|pseudoscalar|charmed|bottom|beauty|[BDK])[-\w\s(){}^*+$_]{0,40}mesons", 2.5),
            R(r"meson[-\s](anti-?meson )?mixing|\\Delta\s*[FB]\s*=\s*[12]|oscillation of B", 2),
            R(r"CP[-\s]violat|CP asymmetr", 1.5),
            R(r"\b(LHCb|Belle\s*II|Belle|BaBar|BESIII|NA62|KOTO)\b", 1.5, cs=True),
            # experimental flavour results: a measurement near a flavour-experiment name
            R(r"(?-i:LHCb|Belle|BaBar|BESIII|CLEO|NA62|KOTO).{0,250}(branching (fraction|ratio)|asymmetr|mixing|amplitude analysis|Dalitz|form factors?|lifetime|observation of|measurement)"
              r"|(branching (fraction|ratio)|asymmetr|mixing|amplitude analysis|Dalitz|form factors?|lifetime|observation of|measurement).{0,250}(?-i:LHCb|Belle|BaBar|BESIII|CLEO|NA62|KOTO)", 3),
            R(r"\\Lambda_\{?[cb]|Λ_?[cb]|\bD_\{?s|\\Xi_\{?[cb]|\\Omega_\{?[cb]|\bB_\{?c\b|\bD\^\{?\(?\*|\bD_\{?s[0J]", 2, cs=True),
            R(r"heavy[-\s]quark|bottom quark|\bb[-\s]quark|beauty", 0.5),
            R(r"\bmuon g-?2\b|anomalous magnetic moment of the muon|\(g-2\)_\\?mu|a_\\?mu", 2),
            R(r"electric dipole moments?|\bEDMs?\b", 1.5),
            R(r"hadronic (matrix elements?|form factors?)|form factors?", 1),
            R(r"\btau (lepton|decays?)", 1.5),
            R(r"\bflavou?r\b", 0.5),
            R(r"strong[-\s]CP|QCD axion|\\bar\{?\\theta|θ̄", -1.5),
            # negative evidence: heavy-ion / generic QCD usage of "flavour"
            R(r"heavy[-\s]ion|quark[-\s]gluon plasma|nucleus[-\s]nucleus|\b(pPb|PbPb|AuAu)\b|\b(Au|Pb|p|d)\s*[+-]\s*(Au|Pb)\b|one-flavou?r|two-flavou?r|flavou?r-dependent quark", -3),
        ],
    },
    "eft": {
        "name": "EFT",
        "rules": [
            R(r"\bSMEFT\b|standard model effective (field )?theory", 4),
            R(r"\b\\?nu?SMEFT\b|\\nu\s*SMEFT|νSMEFT", 4),
            R(r"\bLEFT\b|\bWET\b", 4, cs=True),
            R(r"low[-\s]energy effective (field )?theory|weak effective (field )?theory", 4),
            R(r"\bHEFT\b|Higgs effective (field )?theory|electroweak chiral Lagrangian", 4),
            R(r"\bHQET\b|heavy[-\s]quark effective theory", 4),
            R(r"\bNRQCD\b|\bpNRQCD\b|non-?relativistic QCD|\bNREFT\b", 3),
            R(r"\bSCET\b|soft[-\s]collinear effective", 3),
            R(r"\bChPT\b|chiral perturbation theory|chiral effective", 3),
            R(r"effective field theor(y|ies)|\bEFTs?\b", 3),
            R(r"effective (theory|Lagrangian|operators?|interactions?)", 2),
            R(r"Wilson coefficients?", 3),
            R(r"dimension[-\s](five|six|seven|eight|5|6|7|8)\b|\bdim-?[5678]\b|\bd\s*=\s*[5678]\b", 3),
            R(r"higher[-\s]dimension(al)? operators?|operator basis|Warsaw basis", 3),
            R(r"one-loop matching|tree-level matching|matching (conditions?|onto|to)", 2),
            R(r"anomalous dimensions?|renormali[sz]ation[-\s]group (evolution|running|equations?)|\bRGEs?\b", 1.5),
            R(r"global fits?", 1), R(r"new physics scale", 1),
        ],
    },
    "neutrino": {
        "name": "Neutrino physics",
        "rules": [
            R(r"neutrinos?", 2),
            R(r"\\nu", 1),
            R(r"neutrinoless double[-\s]beta|0\s*\\?nu\s*\\?beta\s*\\?beta|0νββ|double[-\s]beta decay", 4),
            R(r"seesaw|see-saw", 3), R(r"sterile", 2),
            R(r"\bPMNS\b|mass ordering|mass hierarchy|leptonic (mixing|CP)", 3),
            R(r"\b(DUNE|Hyper-?K(amiokande)?|JUNO|IceCube|KATRIN|NOvA|T2K|KM3NeT|Super-?K(amiokande)?|MicroBooNE|SBND|Daya Bay|IceCube-Gen2|Project 8)\b", 3, cs=True),
            R(r"Majorana|Dirac neutrino|Dirac mass", 2),
            R(r"\bCE\\?nu?NS\b|CEvNS|coherent elastic neutrino", 4),
            R(r"\bNSIs?\b|non-?standard (neutrino )?interactions?", 3),
            R(r"oscillations?", 1), R(r"right[-\s]handed neutrinos?|heavy neutral leptons?|\bHNLs?\b", 3),
        ],
    },
    "collider": {
        "name": "Collider",
        "rules": [
            R(r"\b(LHC|HL-LHC|LHCb?|FCC(-ee|-hh)?|CEPC|SppC|ILC|CLIC|Tevatron|LEP|EIC)\b", 2.5, cs=True),
            R(r"\b(ATLAS|CMS)\b", 3, cs=True),
            R(r"(muon|hadron|lepton|e\+e-|electron-positron|future) colliders?|colliders?\b", 2.5),
            R(r"Higgs (boson )?(production|decays?|couplings?|self-coupling|pair)|di-?Higgs|triple-Higgs|\bHiggs boson\b", 2.5),
            R(r"top[-\s]quarks?( pair)?( production)?|\bt\\bar\{?t\}?|t\bar t|ttbar|single[-\s]top", 1.5),
            R(r"Drell-?Yan|di-?jets?|di-?bosons?|vector[-\s]boson (fusion|scattering)|\bVBF\b|\bVBS\b|missing transverse", 2),
            R(r"(searches|search) for .{0,60}(resonances?|bosons?|particles?|partners?|leptoquarks?|\bW'|\bZ'|supersymmetr)", 2),
            R(r"parton (shower|distribution)|\bPDFs?\b|NNLO|N3LO|next-to-next-to-leading|jet (substructure|algorithms?)|event generator", 1.5),
            R(r"(?-i:\\sqrt\{?s\}?)\s*=?\s*\d+|\d+(\.\d+)?\s*TeV|integrated luminosity|fb\^\{?-1", 1.5),
            R(r"heavy[-\s]ion|quark[-\s]gluon plasma|nucleus[-\s]nucleus|\b(PbPb|AuAu)\b", -2),
        ],
    },
    "cosmo": {
        "name": "DM & Cosmo",
        "rules": [
            # dark matter
            R(r"dark matter", 4), R(r"\bDM\b", 3, cs=True),
            R(r"\bWIMPs?\b|\bFIMPs?\b|\bSIMPs?\b", 3),
            R(r"axions?|axion[-\s]like|\bALPs?\b", 2.5),
            R(r"dark (photons?|sectors?|Higgs|scalars?|fermions?|radiation)|hidden sector", 2),
            R(r"relic (abundance|density)|freeze[-\s](out|in)", 3),
            R(r"(direct|indirect) detection|\b(XENONnT|LZ|LUX-ZEPLIN|PandaX|DarkSide|SuperCDMS|CRESST|Fermi-LAT|CTA|AMS-02)\b", 3),
            R(r"primordial black holes?|\bPBHs?\b", 2),
            R(r"self-?interacting dark|fuzzy dark|ultralight (dark|scalar|boson)", 3),
            R(r"portal", 1), R(r"Sommerfeld", 1.5),
            # baryogenesis / leptogenesis
            R(r"baryogenesis", 5), R(r"leptogenesis", 5),
            R(r"baryon asymmetry|matter[-\s]antimatter asymmetry|baryon[-\s]to[-\s]photon", 4),
            R(r"sphaleron", 3), R(r"Affleck-?Dine", 4), R(r"Sakharov", 3),
            R(r"(strong )?first[-\s]order (electroweak )?phase transitions?", 2),
            R(r"electroweak phase transition|\bEWPT\b|bubble (nucleation|wall)", 2.5),
            R(r"lepton (number )?asymmetry|\bB\s*-\s*L\b", 1.5, cs=True),
            # gravitational waves / early universe
            R(r"gravitational[-\s]waves?", 3), R(r"\b(PTAs?|NANOGrav|LISA|EPTA|DECIGO|Einstein Telescope)\b", 3, cs=True),
            R(r"stochastic (gravitational[-\s]wave )?background|pulsar timing", 3),
            R(r"\binflation(ary)?\b|reheating|early universe|\bBBN\b|big[-\s]bang nucleosynthesis|cosmic microwave", 1.5),
        ],
    },
    "ml": {
        "name": "AI/ML",
        "rules": [
            R(r"machine[-\s]learning|deep[-\s]learning|artificial intelligence", 4),
            R(r"(?-i:\bAI\b)|(?-i:\bML\b)|(?-i:\bLLMs?\b)|large language models?|foundation models?", 3),
            R(r"neural (networks?|net|operators?)|transformers?\b|graph neural|\bGNNs?\b|autoencoders?|normali[sz]ing flows?|diffusion models?", 3),
            R(r"generative (models?|adversarial)|\bGANs?\b|simulation[-\s]based inference|likelihood[-\s]free|anomaly detection", 3),
            R(r"reinforcement learning|symbolic regression|boosted decision trees?|\bBDTs?\b|XGBoost|Bayesian (optimi[sz]ation|neural)|active learning|AI agents?", 2.5),
            R(r"training (data|set|sample)|trained (on|with)|supervised|unsupervised", 1),
        ],
    },
}

# Area priority (user preference): the main label of a paper is the highest-priority area
# whose score is at least half of its best score.
PRIORITY = ["flavor", "eft", "collider", "neutrino", "cosmo", "ml"]

# Fine-grained sub-topics for the monthly "Hot topics" analysis.
# (label, parent category, pattern)
SUBTOPICS = [
    # {X} marks a case-sensitive acronym fragment; everything else ignores case.
    ("b → s ℓℓ / R(K)", "flavor", r"b\s*(\\to|\\rightarrow|→|->)\s*\(?\s*s\s*,?\s*d?\s*\)?\s*(\\mu|μ)\^\{?\+|{B}\}?(\^\{?[+0-]\}?|_\{?[sd]\}?(\^\{?[+0-]\}?)?)?\s*(\\to|\\rightarrow|→|->)[^$]{0,30}(\\mu|μ)\^\{?\+\}?\s*(\\mu|μ)\^\{?-|b\s*(\\to|\\rightarrow|→|->)\s*s\s*(\\ell|ℓ|\\mu|μ|mu\b|e\^|ll\b|\\ell)|{R_\{?K\b}(?!\}?\s*=\s*\\mathcal\{?B\}?\s*\(\s*{B}[^)]{0,12}(\\to|→)\s*(\\chi|χ|\\psi|ψ|J/|X\())|{R_\{?K\^}|{R\(K}|{B}\}?(\^\{?[+0-]\}?|_\{?[sd]\}?(\^\{?[+0-]\}?)?)?\s*(\\to|\\rightarrow|→|->)\s*(\\overline\{|\\bar\{?)?K\}?(\^\{?[+0*(\)-]+\}?|_\{?[SL]\}?)?\s*(\\mu|μ|\\ell|ℓ|e\^)(?![^$]{0,8}(\\nu|ν))|b\s*(\\to|\\rightarrow|→)\s*s\$?[^.]{0,60}dileptons?|(\\Lambda|Λ)_\{?b\}?(\^\{?0\}?)?\s*(\\to|\\rightarrow|→)\s*(\\Lambda|Λ)(?!_\{?c)[^$]{0,25}((\\mu|μ)\^|(\\ell|ℓ)\^|(\\ell|ℓ)(\\ell|ℓ))|{P_5'}|angular (analysis|observables) of {B}"),
    # R(D)-type ratios: the ratio holds only the charm hadron with its scripts, so hadronic ratios such as
    # R_{D^+K^{*0}} and charm-decay asymmetries R(D^0, K_S ω) do not count
    ("b → c τν / R(D(*))", "flavor", r"b\s*(\\to|\\rightarrow|→|->)\s*c\s*(\\tau|τ|\\ell|ℓ)"
     r"|(?-i:(R|\\mathcal\s*\{R\}|\\cal\s*R)\s*(\(|_\{?)\s*(D|J\s*/\s*\\?(psi|Psi|ψ|Ψ)|\\Lambda_\{?c\}?|Λ_?c)(\s*[\^_]\s*(\{[^\x7b\x7d,]{0,12}\}|\\[A-Za-z]+|[^\s\x7b\x7d,\\]))*\s*(\)|\}|\$|,\s*D|,?\s+(and|or)\b)(?!\s*=\s*(\\Gamma|Γ|\\frac)))"
     r"|{(B|\\Lambda_\{?b|Λ_?b)}[^$]{0,15}(\\to|\\rightarrow|→)\s*[^$]{0,25}?(D|J/|\\Lambda_\{?c|Λ_?c|X_\{?c)[^$]{0,30}(\\tau|τ)"
     r"|charged[-\s]current (B )?anomal"),
    ("b → sνν̄ / B → Kνν̄", "flavor", r"\\nu\s*\\bar\{?\\nu|νν̄|ν\s*ν̄|nu\s*nubar|{B}\}?(\^\{?[+0-]\}?|_\{?[sd]\}?(\^\{?[+0-]\}?)?)?\s*(\\to|\\rightarrow|→|->)\s*(\\overline\{|\\bar\{?)?K\}?(\^\{?[+0*(\)-]+\}?|_\{?[SL]\}?)?\s*(\\nu|ν)|b\s*(\\to|\\rightarrow|→|->)\s*s\s*(\\nu|ν)"),
    ("|V_cb|, |V_ub| & CKM", "flavor", r"V_\{?[cu]b|\|V_|{CKM}|unitarity triangle|Cabibbo angle|{V_\{?ud}"),
    ("B_s / B mixing & CP violation", "flavor", r"({B}|{B_s}|meson)[-\s]mixing|\\Delta M_|\\phi_s|\\sin\s*2\\beta|{B}.{0,40}CP[-\s](violat|asymm)|CP[-\s](violat|asymm).{0,40}{B}\b"),
    ("Non-leptonic B decays", "flavor", r"non-?leptonic|two-body (hadronic )?(B )?decays?|QCD factori[sz]ation|charmless"),
    ("Kaon physics", "flavor", r"(rare|semileptonic|leptonic|radiative|neutral|charged) kaons? (decays?|physics)|kaon (decays?|mixing|physics|sector|CP)|kaons? (decays?|mixing)|{K}(\^\{?[+0-]\}?|_\{?[SL]\}?)?\s*(\\to|\\rightarrow|→|->)\s*\\?(pi|π)|\\varepsilon'|\\epsilon'|\\(var)?epsilon_\{?K|ε_K|ε'|{NA62}|{KOTO}|{K_L\b}\s*(\\to|→)"),
    ("Charm physics", "flavor", r"charm (decays?|mixing|mesons?|baryons?|CP)|{D}[-\s]?mesons?|{\bD\^?0\b}|{\bD_s\b}|{\bD\^0}"),
    ("Lepton flavor violation", "flavor", r"lepton[-\s]flavou?r[-\s]violat|{\bc?LFV\b}|(\\mu|μ|\\tau|τ)\s*(\\to|\\rightarrow|→|->)\s*(e|\\mu|μ)\s*(\\gamma|γ)|(\\mu|μ)\s*(\\to|\\rightarrow|→|->)\s*e|(\\mu|μ)\s*(\\to|→)\s*3\s*e|charged[-\s]lepton[-\s]flavou?r|mu-to-e|{\bMEG\b}|{Mu2e}|{COMET}|{Mu3e}"),
    ("Muon g-2", "flavor", r"\bg\s*(-|−|–|\$-\$)\s*2\b|\(g\s*[-−]\s*2\)|anomalous magnetic moment|hadronic vacuum polari[sz]ation|{\bHVP\b}|light-by-light"),
    ("EDMs", "flavor", r"electric dipole moments?|{\bEDMs?\b}"),
    ("Heavy-flavor form factors (lattice)", "flavor", r"form factors?.{0,60}(lattice|{B}\b|{D}\b)|lattice.{0,60}form factors?|decay constants?|bag parameters?"),
    ("Exotic hadrons / quarkonium", "flavor", r"tetraquark|pentaquark|exotic (hadrons?|states?)|{X\(3872\)}|{T_\{?cc}|quarkonium|charmonium|bottomonium|toponium"),
    # experiments (their own group in Topics)
    ("LHCb", "exp", r"{LHCb}"),
    ("Belle II", "exp", r"{Belle[\s-]?II}"),
    ("Belle", "exp", r"{Belle}(?![\s-]?II)"),
    ("BESIII", "exp", r"{BES[\s-]?III}"),
    ("BaBar", "exp", r"{BaBar}|{BABAR}"),
    ("CLEO", "exp", r"{CLEO}"),
    ("HFLAV averages", "exp", r"{HFLAV}|{HFAG}|Heavy Flavou?r Averaging Group"),
    ("PDG", "exp", r"{PDG}|Particle Data Group|Review of Particle Physics"),
    ("NA62 / KOTO", "exp", r"{NA62}|{KOTO}"),
    ("Super tau-charm factory", "future", r"{STCF}|{SCTF}|[Ss]uper [Tt]au[-\s][Cc]harm"),
    ("ATLAS", "expc", r"{ATLAS}"),
    ("CMS", "expc", r"{CMS}(?![-\s]?(energy|frame))"),
    ("ALICE", "expc", r"{ALICE}"),
    ("Tevatron (CDF, D0)", "expc", r"{CDF}|{D\\O}|{D0} (collaboration|experiment|detector)|Tevatron"),
    ("HL-LHC", "future", r"{HL-?LHC}|High[-\s]Luminosity LHC"),
    ("FCC-ee", "future", r"{FCC-?ee}|Tera-?Z"),
    ("FCC-hh", "future", r"{FCC-?hh}|100\s*TeV (pp|proton)"),
    ("CEPC", "future", r"{CEPC}"),
    ("ILC", "future", r"{\bILC\b}|International Linear Collider"),
    ("CLIC", "future", r"{CLIC}"),
    ("Muon collider", "future", r"muon collider"),
    ("EIC", "future", r"{\bEIC\b}|Electron[-\s]Ion Collider"),
    ("LHeC / FCC-eh", "future", r"{LHeC}|{FCC-?eh}"),
    ("Inclusive B decays / heavy-quark expansion", "flavor", r"inclusive (semileptonic|radiative|rare)? ?{B}|inclusive.{0,25}({B}\b|{B}\s*(\\to|→)|\\bar\{?{B}|{b}\s*(\\to|→)|b-hadron|{B} mesons?)|inclusive semileptonic (b|B)|heavy[-\s]quark expansion|{HQE}|kinetic scheme|{B}\s*(\\to|→)\s*X_\{?[cus]"),
    ("B_c & Λ_b decays", "flavor", r"{B_\{?c}|\\Lambda_\{?b|Λ_?b"),
    ("Invisible / dark states in meson decays", "flavor", r"invisible (fermions?|particles?|decays?|states?)|{X_\{?\\?(rm |text\{)?inv}|{B}\s*(\\to|→)\s*K.{0,25}(\\chi|χ|inv|missing)|{K}.{0,10}(\\to|→)\s*\\?pi.{0,15}(\\chi|χ|inv|{X})|light dark (fermions?|states?|sector).{0,60}(meson|decays?)"),
    ("Top-quark EFT & top FCNC", "eft", r"top[-\s]quarks?.{0,80}({SMEFT}|effective|anomalous|{FCNC}|flavou?r[-\s]changing)|({SMEFT}|anomalous|{FCNC}).{0,60}top[-\s]quarks?|{Wtb}|top FCNC|\bt\s*(\\to|→)\s*[qcu]\s*(\\gamma|γ|{Z}|g\b|h\b)"),
    ("Dark-matter EFT", "eft", r"dark[-\s]matter effective (field )?theor|{DM ?EFT}|dark ?{SMEFT}|{DSMEFT}|effective (operators?|interactions?).{0,60}dark (matter|fermions?)|dark (matter|fermions?).{0,60}effective (operators?|interactions?|field)"),
    ("SMEFT fits & phenomenology", "eft", r"{SMEFT}|standard model effective"),
    ("SMEFT/LEFT matching & running", "eft", r"(one|two)-loop (matching|running|renormali)|anomalous dimensions?|{\bRGEs?\b}|matching (onto|to|conditions)|{\bLEFT\b}|{\bWET\b}|weak effective theory|low-energy effective"),
    # approach: full model vs simplified model vs EFT
    ("UV-complete theories", "eft", r"{UV}[-\s]complet(e|ion|ions)|ultraviolet[-\s]complet(e|ion|ions)|{UV} (models?|theor(y|ies)) (behind|for|that|generating)|(tree|one)-level (UV )?completions?|explicit (UV )?(models?|completions?)|renormali[sz]able (UV )?(models?|completions?)|{UV} origin"),
    ("Simplified models", "eft", r"simplified (models?|theor(y|ies)|scenarios?|frameworks?|mediators?)|single[-\s]mediator (models?|extensions?)|minimal (extensions?|models?) with (a|one) (single )?(new )?(mediator|scalar|vector|fermion)"),
    ("EFT framework", "eft", r"effective field theor(y|ies)|{\bEFTs?\b}|effective (operators?|Lagrangians?|interactions?|couplings?) (of|at|in|for|with)|higher[-\s]dimensional operators?|dimension[-\s](five|six|seven|eight|5|6|7|8) operators?|Wilson coefficients?"),
    # EFT foundations
    ("Anomalous dimensions (ADM)", "eft", r"anomalous[-\s]dimension matri(x|ces)|anomalous[-\s]dimensions? of|(one|two|three|four|five)-loop anomalous dimension|anomalous dimensions? (of|for) (the )?(dimension|operators?|Wilson)|(one|two|three)-loop anomalous dimensions? (of|for) (the )?(dimension|operators?|Wilson|four-fermion|effective)|anomalous dimensions? of (four-fermion|dimension|effective) operators"),
    ("RG running (RGE)", "eft", r"{\bRGEs?\b}|renormali[sz]ation[-\s]group (equations?|evolution|running|improve|flow|mixing)|{\bRG\b} (running|evolution|equations?|flow|mixing|improve)|(one|two)-loop running|operator mixing|renormali[sz]ation of (the )?(dimension|operators?|effective)"),
    ("On-shell methods & amplitudes", "eft", r"on-?shell (methods?|amplitudes?|renormali[sz]ation|recursion|approach|techniques?|constructi|basis|perspective)|spinor[-\s]helicity|amplitude[-\s](based|methods?|bootstrap)|(scattering )?amplitudes?.{0,40}(EFT|effective field|anomalous dimension|renormali)|{BCFW}|form factors? of (EFT )?operators"),
    ("Unitarity bounds & methods", "eft", r"(perturbative|partial[-\s]wave|tree-level|s-wave) unitarity|unitarity (bounds?|constraints?|violation|limits?|cuts?|methods?|of the (S|s)[-\s]matrix)|generali[sz]ed unitarity|{\bS}-matrix unitarity"),
    ("Positivity & causality bounds", "eft", r"positivity (bounds?|constraints?|conditions?)|causality (bounds?|constraints?)|dispersion relations?.{0,50}(EFT|effective|Wilson|coefficients?)|(EFT|S-matrix) bootstrap|analyticity.{0,30}(bounds?|constraints?)"),
    ("Heat kernel & functional methods", "eft", r"heat[-\s]kernel|covariant derivative expansion|{\bCDE\b}|functional (matching|methods?|approach)|universal one-loop effective action|{UOLEA}|path[-\s]integral (matching|methods?)|method of regions"),
    ("Hilbert series & operator bases", "eft", r"Hilbert series|operator bas(is|es)|Young (tableau|diagram)|{Green'?s?} basis|field redefinitions?|redundant operators|counting (of )?(independent )?operators|{\bBasisGen\b}|{Sym2Int}"),
    ("Geometric SMEFT & field-space geometry", "eft", r"{geoSMEFT}|field[-\s]space (geometry|curvature)|geometric (SMEFT|formulation|approach to (the )?EFT)|{\bHEFT\b}.{0,40}(geometry|curvature)"),
    ("Dimension-8 & positivity", "eft", r"dimension[-\s](eight|8)|\bdim-?8\b|positivity bounds?"),
    ("HEFT & Higgs couplings", "eft", r"{\bHEFT\b}|Higgs effective|electroweak chiral|Higgs (self-)?couplings?|trilinear"),
    ("HQET / NRQCD / SCET", "eft", r"{HQET}|heavy[-\s]quark effective|{[pv]?NRQCD}|non-?\s?relativistic QCD|{SCET}|soft-collinear|heavy[-\s]quark expansion"),
    ("Chiral EFT / ChPT", "eft", r"{ChPT}|chiral perturbation|chiral effective|pionless"),
    ("νSMEFT / HNL EFT", "eft", r"{\\nu ?SMEFT}|νSMEFT|{N_?R ?SMEFT}|heavy neutral leptons?.{0,40}effective|sterile neutrinos?.{0,40}effective"),
    ("0νββ decay", "neutrino", r"neutrinoless|0\s*\\?nu\s*\\?beta|0νββ|double[-\s]beta"),
    ("Neutrino mass models / seesaw", "neutrino", r"seesaw|see-saw|radiative neutrino mass|scotogenic|neutrino mass (model|generation|matri)|Weinberg operator"),
    ("Oscillations & mass ordering", "neutrino", r"neutrino oscillation|oscillation (experiment|parameter|data)|mass ordering|mass hierarchy|\\delta_\{?\\?(rm )?CP|leptonic CP|{DUNE}|{Hyper-?K}|{JUNO}|{T2K}|{NOvA}"),
    ("Sterile neutrinos & HNLs", "neutrino", r"sterile|heavy neutral leptons?|{\bHNLs?\b}|right-?handed neutrinos?"),
    ("Neutrino NSI & CEvNS", "neutrino", r"{\bNSIs?\b}|non-?standard (neutrino )?interactions?|{CEvNS}|{CE\\nu NS}|coherent elastic"),
    ("Astro / cosmic neutrinos", "neutrino", r"{IceCube}|{KM3NeT}|supernova neutrino|solar neutrino|high-?energy neutrino|astrophysical neutrino|neutrino telescope|{N_\{?\\?(rm\s*)?eff}|{\\Sigma m_\\nu}|sum of neutrino masses|cosmic neutrino"),
    ("Flavor symmetries (modular / discrete)", "neutrino", r"modular (symmetry|invarian|flavou?r|forms?)|{\bA_\{?4\b}|{\bS_\{?4\b}|{\bA_\{?5\b}|discrete flavou?r symmetr|texture zeros?|Froggatt-?Nielsen"),
    ("WIMPs & freeze-out", "cosmo", r"{\bWIMPs?\b}|freeze-?out|thermal relic|weakly interacting massive"),
    ("Freeze-in / FIMP", "cosmo", r"freeze-?in|{\bFIMPs?\b}|feebly"),
    ("Axions & ALPs", "cosmo", r"axions?\b|axion-like|{\bALPs?\b}"),
    ("Dark photons & dark sectors", "cosmo", r"dark photons?|dark sectors?|hidden sector|dark QCD|dark showers?|hidden valleys?|dark (pions?|glueballs?|gauge bosons?)|kinetic mixing|dark Higgs|Higgs portal|vector portal"),
    ("Direct detection", "cosmo", r"direct detection|nuclear recoil|electron recoil|{XENON}|{\bLZ\b}|{PandaX}|{DarkSide}|{CRESST}|{SuperCDMS}|neutrino fog|neutrino floor"),
    ("Indirect detection & signals", "cosmo", r"indirect detection|gamma-?ray|annihilation signal|Galactic Cent(er|re) excess|antiproton|positron excess|21[-\s]?cm"),
    ("Ultralight / wave DM", "cosmo", r"ultralight|ultra-light|fuzzy dark|wave dark|scalar field dark matter|boson stars?"),
    ("Primordial black holes", "cosmo", r"primordial black holes?|{\bPBHs?\b}"),
    ("Self-interacting / small-scale", "cosmo", r"self-?interacting dark|{SIDM}|small-scale (structure|problem)|core-cusp"),
    ("Leptogenesis", "cosmo", r"leptogenesis"),
    ("N_eff & dark radiation", "cosmo", r"{N_\{?\\?(rm\s*|mathrm\{|text\{)?\{?eff}|{N_eff}|{N_\{eff\}}|{\\Delta N_}|dark radiation|effective (number of )?(relativistic|neutrino) (species|degrees of freedom)|extra relativistic"),
    ("Big-bang nucleosynthesis", "cosmo", r"{\bBBN\b}|big[-\s]bang nucleosynthesis|primordial (nucleosynthesis|abundances?|helium|deuterium|lithium|element abundances?)|light[-\s]element abundances?"),
    ("Reheating & preheating", "cosmo", r"reheating|preheating|reheat(ing)? temperature|{T_\{?\\?(rm\s*|mathrm\{)?\{?RH}|inflaton decays?"),
    ("Thermal EFT / dimensional reduction", "eft", r"dimensional reduction|high-temperature effective|{3d} (EFT|effective)|thermal (effective|field theory|resummation|EFT)|finite[-\s]temperature (EFT|effective)|{\bEFT\b} at finite temperature"),
    ("Electroweak baryogenesis & phase transitions", "cosmo", r"electroweak baryogenesis|electroweak phase transition|first[-\s]order phase transition|bubble wall|{EWPT}|sphaleron"),
    ("GWs from phase transitions", "cosmo", r"gravitational[-\s]waves?.{0,80}(phase transition|bubble)|(phase transition|bubble).{0,80}gravitational[-\s]waves?|stochastic gravitational|{\bPTAs?\b}|{NANOGrav}|{\bLISA\b}"),
    ("Future colliders", "collider", r"{FCC-?ee}|{FCC}|{CEPC}|{\bILC\b}|{CLIC}|muon collider|{MUonE}|{HL-LHC}|Tera-?Z|{EIC}\b"),
    ("Higgs physics", "collider", r"Higgs (boson )?(production|decays?|couplings?|self-coupling|pair|width)|di-?Higgs|triple-Higgs|{\bhh\b}|trilinear"),
    ("Top quark at colliders", "collider", r"top[-\s]quarks?.{0,40}(production|pair|collider|{LHC})|{\bt\\bar\{?t}|ttbar|single[-\s]top|toponium|four[-\s]top"),
    ("BSM searches (ATLAS/CMS)", "collider", r"(searches|search) for|{ATLAS}|{CMS}|exclusion limits?|leptoquarks?|{\bW'}|{\bZ'}|vector-?like (quarks?|leptons?)|supersymmetr|{SUSY}"),
    ("QCD precision & PDFs", "collider", r"{NNLO}|{N3LO}|next-to-next-to-leading|parton (shower|distribution)|{\bPDFs?\b}|resummation|jet (substructure|algorithms?)|event generator"),
    ("ML for event analysis & tagging", "ml", r"(jet|flavou?r|top|event|particle) tagg(ing|er)|classif(ier|ication)|anomaly detection|event selection|reconstruction"),
    ("Simulation-based inference", "ml", r"simulation[-\s]based inference|likelihood[-\s]free|neural (posterior|likelihood|ratio) estimation|amortized"),
    ("Generative models & fast simulation", "ml", r"generative|normali[sz]ing flows?|diffusion models?|{\bGANs?\b}|fast simulation|surrogate|emulat(or|ion)"),
    ("LLMs & AI agents", "ml", r"large language models?|{\bLLMs?\b}|AI agents?|foundation models?|agentic|ChatGPT|{\bGPT-?\d}"),
    ("Affleck-Dine & other mechanisms", "cosmo", r"Affleck-?Dine|Q-?balls?|cogenesis|asymmetric dark matter|darkogenesis|baryogenesis (via|from|through)"),
]


def _cs(p):
    """Turn {...} fragments into case-sensitive groups (?-i:...)."""
    out, depth, buf = [], 0, ""
    i = 0
    while i < len(p):
        ch = p[i]
        if ch == "\\" and i + 1 < len(p):
            buf += p[i:i + 2]; i += 2; continue
        if ch == "{" and depth == 0 and not re.match(r"\{\d", p[i:]):
            out.append(buf); buf = ""; depth = 1; i += 1; continue
        if ch == "}" and depth == 1:
            out.append("(?-i:" + buf + ")"); buf = ""; depth = 0; i += 1; continue
        buf += ch; i += 1
    out.append(buf)
    return "".join(out)


SUBTOPICS = [(lab, cat, re.compile(_cs(p), re.I)) for lab, cat, p in SUBTOPICS]
NEEDS = {  # labels that also need some wording in the title or abstract
    "Muon g-2": re.compile(r"muon|g\s*(-|−|–|\$-\$)\s*2\b|\(g\s*[-−]\s*2\)|a_\{?(\\mu|μ)", re.I),
    "Indirect detection & signals": re.compile(r"dark matter|\bDM\b|WIMP|annihilat|axion|decaying (dark|particle)", re.I),
    "Anomalous dimensions (ADM)": re.compile(r"operators?|Wilson|SMEFT|LEFT|effective (field )?theor", re.I),
    "Geometric SMEFT & field-space geometry": re.compile(r"(?-i:SMEFT|HEFT)|Higgs (effective|sector|field)|Standard Model effective", re.I),
}

# Subtopic labels count only if the paper is also in their parent area,
# except these "bridge" topics which are also useful on their own.
BRIDGE = {"Lepton flavor violation", "LLMs & AI agents", "Dark photons & dark sectors", "Muon g-2", "EDMs", "Future colliders", "Dark-matter EFT", "Higgs physics", "Invisible / dark states in meson decays", "Exotic hadrons / quarkonium", "GWs from phase transitions",
          "Flavor symmetries (modular / discrete)", "Anomalous dimensions (ADM)", "RG running (RGE)", "On-shell methods & amplitudes",
          "Unitarity bounds & methods", "Positivity & causality bounds", "Heat kernel & functional methods", "Hilbert series & operator bases",
          "Geometric SMEFT & field-space geometry", "Thermal EFT / dimensional reduction",
          "UV-complete theories", "Simplified models", "EFT framework",
          "N_eff & dark radiation", "Big-bang nucleosynthesis", "Reheating & preheating",
          "LHCb", "Belle II", "Belle", "BESIII", "BaBar", "CLEO", "HFLAV averages", "PDG", "CMS", "ATLAS", "NA62 / KOTO", "Super tau-charm factory", "ATLAS", "CMS", "ALICE", "Tevatron (CDF, D0)", "HL-LHC", "FCC-ee", "FCC-hh", "CEPC", "ILC", "CLIC", "Muon collider", "EIC", "LHeC / FCC-eh"}


def _score(rules, title, abstract):
    s = 0.0
    for rx, w in rules:
        if rx.search(title):
            s += 3 * w
        elif rx.search(abstract) or rx.search(title + " . " + abstract):
            s += w
    return s


# Experiment tags mark papers BY the collaboration (its name in the author list, or a talk given
# "for / on behalf of" it). Theory and phenomenology papers that only mention an experiment are not tagged.
_C = r"(?i:\s*(and|&|/|,|\|)?\s*[\w\s-]{0,12}\s*collaborations?)"
COLLAB = {
    "LHCb": r"LHCb" + _C, "Belle II": r"Belle[\s-]?II" + _C, "Belle": r"Belle(?![\s-]?II)" + _C + r"|Belle\s*(and|&|\|)\s*Belle[\s-]?II" + _C,
    "BESIII": r"BES[\s-]?III" + _C, "BaBar": r"(?i:BaBar)" + _C, "CLEO": r"CLEO(-?c)?" + _C,
    "HFLAV averages": r"HFLAV|HFAG|(?i:Heavy Flavou?r Averaging Group)", "PDG": r"(?i:Particle Data Group)",
    "NA62 / KOTO": r"(NA62|KOTO)" + _C, "ATLAS": r"ATLAS" + _C, "CMS": r"CMS" + _C, "ALICE": r"ALICE" + _C,
    "Tevatron (CDF, D0)": r"(CDF|D0|D\\O|DØ|D-Zero|DZero)" + _C,
}
COLLAB = {k: re.compile(r"(?<![\w-])(?:" + v + ")") for k, v in COLLAB.items()}  # whole names: CALICE is not ALICE
# the averaging groups sign their reports by title rather than as a collaboration
COLLAB_TITLE = {"HFLAV averages": re.compile(r"HFLAV|HFAG|Averages of b-hadron|Heavy Flavou?r Averaging Group", re.I),
                "PDG": re.compile(r"Review of Particle Physics|Particle Data Group", re.I)}


def collab_text(authors, comment=""):
    """The text where a collaboration signs a paper: the author list and an 'on behalf of' comment."""
    behalf = " ".join(re.findall(r"(?i)(?:on behalf of|for) the ([^.;,()]{0,60}collaborations?)", comment or ""))
    return " | ".join(authors or []) + " | " + behalf


def classify(title, abstract, authors=None, comment=""):
    """Return (categories sorted by score, {cat: score}, [subtopics])."""
    scores = {}
    for key, cat in CATEGORIES.items():
        s = _score(cat["rules"], title, abstract)
        if s >= THRESHOLD:
            scores[key] = round(s, 1)
    cats = sorted(scores, key=lambda k: -scores[k])
    if cats:  # main label: highest-priority area with at least half of the best score
        best = scores[cats[0]]
        main = next((k for k in PRIORITY if k in scores and scores[k] >= 0.5 * best), cats[0])
        cats = [main] + [k for k in cats if k != main]
    text = title + " \n " + abstract
    subs = []
    ctext = collab_text(authors, comment) if authors is not None else None
    for lab, parent, rx in SUBTOPICS:
        if lab in COLLAB:  # experiment tag: only the collaboration's own papers
            if ctext is not None and (COLLAB[lab].search(ctext) or (lab in COLLAB_TITLE and COLLAB_TITLE[lab].search(title))):
                subs.append(lab)
        elif (parent in scores or lab in BRIDGE) and rx.search(text) and (lab not in NEEDS or NEEDS[lab].search(text)):
            subs.append(lab)
    return cats, scores, subs


# --------------------------------------------------------------------------
# Extractive "key result" summary
# --------------------------------------------------------------------------
_SENT = re.compile(r"(?<=[.!?])\s+(?=[A-Z\\$(])")
AIM = re.compile(r"\b(we|this (paper|work|letter|article)|here)\b.{0,40}\b(study|investigate|propose|present|consider|explore|analy[sz]e|revisit|introduce|develop|examine|perform|compute|calculate|report)", re.I)
RESULT = re.compile(r"\b(we (find|show|obtain|demonstrate|conclude|observe|derive|measure|determine|establish|report|exclude|constrain|set)|(our )?results? (show|indicate|suggest|imply)|is (measured|found|observed|determined)|are (measured|found|observed|determined)|(upper )?limits? (of|on)|significance of|sigma|\\sigma|we set)\b", re.I)
NUM = re.compile(r"\d|\\pm|σ|\\sigma|%")


def summarize(abstract):
    """Return {'aim': str, 'result': str} picked from the abstract."""
    sents = [s.strip() for s in _SENT.split(abstract.strip()) if len(s.strip()) > 25]
    if not sents:
        return {"aim": abstract[:300], "result": ""}
    aim = next((s for s in sents if AIM.search(s)), sents[0])
    best, best_score = "", 0
    for i, s in enumerate(sents):
        if s == aim:
            continue
        sc = 0
        if RESULT.search(s):
            sc += 3
        if NUM.search(s):
            sc += 1
        sc += i / len(sents)  # results tend to be late in the abstract
        if sc > best_score:
            best, best_score = s, sc
    if best_score < 1.5:
        best = sents[-1] if sents[-1] != aim else ""
    return {"aim": aim, "result": best}


# --------------------------------------------------------------------------
# Personal profile match (scripts/my_profile.py)
# --------------------------------------------------------------------------
try:
    import my_profile as _P
except ImportError:  # pragma: no cover
    _P = None

PROFILE = []
if _P is not None:
    PROFILE = [(lab, w, [re.compile(_cs(p), re.I) for p in pats]) for lab, w, pats in _P.CLUSTERS]
    WATCH = {a.lower(): a for a in _P.WATCH_AUTHORS}
    MATCH_THRESHOLD = _P.MATCH_THRESHOLD
else:
    WATCH, MATCH_THRESHOLD = {}, 1e9


def profile_match(title, abstract, authors):
    """Return (score, [cluster labels], [watched authors])."""
    score, why = 0.0, []
    for lab, w, rxs in PROFILE:
        s = 0.0
        for rx in rxs:
            if rx.search(title):
                s += 3
            elif rx.search(abstract) or rx.search(title + " . " + abstract):
                s += 1
        s = min(s, 6)  # a single theme cannot dominate
        if s:
            score += w * s / 2
            if w * s / 2 >= 1.5:
                why.append(lab)
    watch = [a for a in authors if a.lower() in WATCH]
    if watch:
        score += 3
    return round(score, 1), why, watch


# --------------------------------------------------------------------------
# Short research tags shown in the app (max ~4 per paper)
# --------------------------------------------------------------------------
SHORT = {
    "b → s ℓℓ / R(K)": "b→sℓℓ", "b → c τν / R(D(*))": "b→cτν", "b → sνν̄ / B → Kνν̄": "b→sνν̄",
    "|V_cb|, |V_ub| & CKM": "CKM", "B_s / B mixing & CP violation": "mixing/CPV",
    "Non-leptonic B decays": "non-lep B", "Kaon physics": "kaons", "Charm physics": "charm",
    "Lepton flavor violation": "LFV", "Muon g-2": "g−2", "EDMs": "EDM",
    "Heavy-flavor form factors (lattice)": "form factors", "Exotic hadrons / quarkonium": "exotics",
    "Inclusive B decays / heavy-quark expansion": "inclusive B", "LHCb": "LHCb", "Belle II": "Belle II", "Belle": "Belle", "BESIII": "BESIII", "BaBar": "BaBar", "CLEO": "CLEO", "HFLAV averages": "HFLAV", "PDG": "PDG", "ATLAS": "ATLAS", "CMS": "CMS", "ALICE": "ALICE", "Tevatron (CDF, D0)": "CDF/D0", "HL-LHC": "HL-LHC", "FCC-ee": "FCC-ee", "FCC-hh": "FCC-hh", "CEPC": "CEPC", "ILC": "ILC", "CLIC": "CLIC", "Muon collider": "muon collider", "EIC": "EIC", "LHeC / FCC-eh": "LHeC", "NA62 / KOTO": "NA62/KOTO", "Super tau-charm factory": "STCF", "B_c & Λ_b decays": "Bc/Λb",
    "Invisible / dark states in meson decays": "invisibles", "Top-quark EFT & top FCNC": "top EFT",
    "Dark-matter EFT": "DM-EFT", "SMEFT fits & phenomenology": "SMEFT",
    "SMEFT/LEFT matching & running": "matching", "Dimension-8 & positivity": "dim-8",
    "Anomalous dimensions (ADM)": "ADM", "RG running (RGE)": "RGE", "On-shell methods & amplitudes": "on-shell",
    "Unitarity bounds & methods": "unitarity", "Positivity & causality bounds": "positivity",
    "Heat kernel & functional methods": "heat kernel", "Hilbert series & operator bases": "Hilbert series",
    "Geometric SMEFT & field-space geometry": "geoSMEFT",
    "UV-complete theories": "UV-complete", "Simplified models": "simplified", "EFT framework": "EFT",
    "HEFT & Higgs couplings": "HEFT", "HQET / NRQCD / SCET": "HQET/SCET", "Chiral EFT / ChPT": "ChPT",
    "νSMEFT / HNL EFT": "νSMEFT", "0νββ decay": "0νββ", "Neutrino mass models / seesaw": "seesaw",
    "Oscillations & mass ordering": "oscillations", "Sterile neutrinos & HNLs": "HNL",
    "Neutrino NSI & CEvNS": "NSI/CEvNS", "Astro / cosmic neutrinos": "astro-ν",
    "Flavor symmetries (modular / discrete)": "flavor sym.", "WIMPs & freeze-out": "WIMP",
    "Freeze-in / FIMP": "freeze-in", "Axions & ALPs": "axion/ALP", "Dark photons & dark sectors": "dark sector",
    "Direct detection": "direct det.", "Indirect detection & signals": "indirect det.",
    "Ultralight / wave DM": "ultralight", "Primordial black holes": "PBH",
    "Self-interacting / small-scale": "SIDM", "Leptogenesis": "leptogenesis",
    "N_eff & dark radiation": "N_eff", "Big-bang nucleosynthesis": "BBN", "Reheating & preheating": "reheating",
    "Thermal EFT / dimensional reduction": "thermal EFT",
    "Electroweak baryogenesis & phase transitions": "EWPT", "GWs from phase transitions": "GW",
    "Future colliders": "future collider", "Higgs physics": "Higgs", "Top quark at colliders": "top",
    "BSM searches (ATLAS/CMS)": "BSM search", "QCD precision & PDFs": "QCD/NNLO",
    "ML for event analysis & tagging": "ML tagging", "Simulation-based inference": "SBI",
    "Generative models & fast simulation": "generative", "LLMs & AI agents": "LLM/AI", "Affleck-Dine & other mechanisms": "AD/cogenesis",
}
_EFT_ACR = [("SMEFT", re.compile(r"(?-i:SMEFT)|standard model effective", re.I)),
            ("LEFT", re.compile(r"(?-i:\bLEFT\b|\bWET\b)|low[-\s]energy effective field|weak effective theory", re.I)),
            ("HEFT", re.compile(r"(?-i:\bHEFT\b)|Higgs effective field", re.I)),
            ("HQET", re.compile(r"(?-i:HQET)|heavy[-\s]quark effective", re.I)),
            ("NRQCD", re.compile(r"(?-i:NRQCD)|non-?relativistic QCD", re.I)),
            ("SCET", re.compile(r"(?-i:SCET)|soft[-\s]collinear effective", re.I)),
            ("ChPT", re.compile(r"(?-i:ChPT)|chiral perturbation", re.I))]
_METHOD = [("lattice", re.compile(r"\blattice (QCD|calculation|simulation|study|determination)|(?-i:\bLQCD\b)", re.I)),
           ("global fit", re.compile(r"global (fit|analysis)|Bayesian (fit|analysis)", re.I)),
           ("2-loop", re.compile(r"two-loop|2-loop|three-loop|NNLO|N3LO", re.I)),
           ("LCSR", re.compile(r"light[-\s]cone sum rules?|(?-i:LCSR)", re.I)),
           ("AI/ML", re.compile(r"machine[-\s]learning|neural network|deep learning|artificial intelligence|(?-i:\bAI\b)|(?-i:\bML\b)|transformer|large language model|(?-i:\bLLMs?\b)|generative model|normali[sz]ing flow|simulation-based inference", re.I))]


def short_tags(p):
    """Brief research tags: method/experiment first, then topics."""
    text = p["title"] + " " + p["abstract"]
    tags = []
    if p.get("primary") == "hep-ex":
        tags.append("exp")
    elif p.get("primary") == "hep-lat":
        tags.append("lattice")
    for lab, rx in _METHOD:
        if lab not in tags and rx.search(text):
            tags.append(lab)
            break
    for lab, rx in _EFT_ACR:  # EFT names first so they are never cut off
        if lab not in tags and rx.search(text):
            tags.append(lab)
    exp = {lab for lab, cat, _ in SUBTOPICS if cat in ("exp", "expc", "future")}
    subs = p.get("subtopics", [])
    for lab in [x for x in subs if x in exp] + [x for x in subs if x not in exp]:  # experiments first, so they are never cut
        t = SHORT.get(lab, lab)
        if t not in tags:
            tags.append(t)
    return tags[:6]
