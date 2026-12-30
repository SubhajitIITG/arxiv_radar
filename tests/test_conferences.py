"""Conference deadlines read from event pages (review of 30 Dec 2026)."""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
import conferences as C

QPC = ("Call for Abstracts | submit a talk abstract | via our Indico page. The deadline to submit an abstract is January 4, 2027. | Registration | "
       "General registration closes on January 4, 2027 | Non-U.S. citizen guest registration | closes on December 21, 2026 | This workshop is not open to the public. | Important Dates | November 3, 2026 | "
       "General registration opens | December 21, 2026 | Additional | non-U.S. citizens | registration deadline for all participants who do not have an active appointment with Brookhaven Lab. | "
       "January 4, 2027 | General registration closes")
MFDM = ("Abstract submission deadline is January 31, 2027. Please pay indicating your registration number. Cancellation and refunds: "
        "Refunds are possible if you cancel your registration until 31st January 2027. After this date the refunds are not possible.")


def test_abstract_deadline_sentence():
    assert C.text_deadlines(QPC, "2027-01-20")["abstract"] == "2027-01-04"


def test_non_citizen_step_is_separate_from_general_registration():
    d = C.text_deadlines(QPC, "2027-01-20")
    assert d["registration"] == "2027-01-04"
    assert d["extra"] == [{"date": "2026-12-21", "what": "extra registration step for non-US citizens"}]


def test_refund_cutoff_is_not_registration():
    d = C.text_deadlines(MFDM, "2027-03-22")
    assert d["abstract"] == "2027-01-31" and "registration" not in d


def test_registration_closed():
    assert C.text_deadlines("Dates: 15 February- 19 February 2027 Registration is now closed", "2027-02-15")["registration_state"] == "closed"


def test_event_page_dates_only_replace_inspire_when_they_disagree_outright():
    assert C.better_dates(["2027-02-08", "2027-02-16"], ["2027-02-22", "2027-03-02"]) == ["2027-02-22", "2027-03-02"]  # moved
    assert C.better_dates(["2027-05-03", "2027-05-07"], ["2027-05-03", "2027-05-08"]) is None   # midnight end time
    assert C.better_dates(["2027-06-20", "2027-06-25"], ["2027-06-21", "2027-07-16"]) is None   # school inside a longer event
