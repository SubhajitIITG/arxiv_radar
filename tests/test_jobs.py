"""Job list clean-up: AJO page parsing, countries, non-jobs and INSPIRE/AJO duplicates (review of 30 Dec 2026)."""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
import jobs as J

FELLOWSHIP = """<html><head><script>function yousure(msg){return confirm(msg);}</script><style>img{display:none}</style></head><body>
<h2>Cornell University, LASSP/Physics</h2><dl><dt>Fellowship ID:</dt><dd>Cornell-LASSP-BWKDOC26 [#32454]</dd>
<dt>Fellowship Title:</dt><dd>Bethe/Wilkins/KIC Postdoctoral Fellowship</dd><dt>Fellowship Type:</dt><dd>Postdoctoral</dd>
<dt>Location:</dt><dd>Ithaca, New York 14853, United States of America [<a>map</a>]</dd>
<dt>Subject Areas:</dt><dd>Physics / Hard Condensed Matter Theory, Machine Learning</dd>
<dt>Appl Deadline:</dt><dd>2026/10/01 23:59:59 (posted 2026/09/01, listed until 2027/03/01)</dd>
<dt>Description:</dt><dd><a>Apply</a></dd></dl><h3>Description</h3><p>Cornell's LASSP is soliciting applications for postdoctoral fellows.</p>
<h3>Application Materials Required:</h3><p>Three reference letters (to be submitted online by the reference writers on this site)</p></body></html>"""

SINGULAR = """<dt>Position Title:</dt><dd>Postdoc in particle theory</dd><dt>Position Type:</dt><dd>Postdoctoral</dd>
<dt>Position Location:</dt><dd>Munich, Bavaria, Germany</dd><dt>Subject Area:</dt><dd>Particle Theory</dd><dt>Starting Date:</dt><dd>2027/10/01</dd>
<dt>Salary Range:</dt><dd>$67,000 - $78,000</dd><dt>Appl Deadline:</dt><dd>2027/01/15 (posted 2026/11/01)</dd>
<dt>Position Description:</dt><dd>Apply</dd><h3>Position Description</h3><p>We invite applications.</p>"""


def test_fellowship_page_fields():
    d = J.parse_ajo(FELLOWSHIP)
    assert d["title"] == "Bethe/Wilkins/KIC Postdoctoral Fellowship"
    assert d["type"] == "Postdoctoral"
    assert d["location"] == "Ithaca, New York 14853, United States of America"
    assert d["deadline"] == "2026-10-01"
    assert d["text"].startswith("Cornell's LASSP is soliciting")
    assert "yousure" not in d["text"] and "display:none" not in d["text"]


def test_location_stops_at_singular_subject_area():
    d = J.parse_ajo(SINGULAR)
    assert d["location"] == "Munich, Bavaria, Germany"
    assert d["title"] == "Postdoc in particle theory"
    assert d["deadline"] == "2027-01-15"


def test_country_names_normalised():
    assert J.norm_location("Amherst, Massachusetts, US") == "Amherst, Massachusetts, United States of America"
    assert J.norm_location("Basel, Basel-Stadt, CH") == "Basel, Basel-Stadt, Switzerland"
    assert J.norm_location("Seoul, Korea, The Republic of") == "Seoul, South Korea"
    assert J.norm_location("Utrecht, Netherlands (Kingdom of the)") == "Utrecht, Netherlands"
    assert J.norm_location("Bern, Switzerland  | | | Subject Area: | Physics") == "Bern, Switzerland"


def test_non_jobs():
    assert J.not_a_job("Physics at Ariel University- M.Sc / Direct Ph.D Program (with scholarship)", [])
    assert J.not_a_job("Career Information Session - Chinese Academy of Sciences", ["SENIOR", "POSTDOC"])
    assert J.not_a_job("High energy physics Ph.D. and/or M.Sc. positions", ["PHD", "MASTER", "POSTDOC"])
    assert J.not_a_job("Fall 2027 International Graduate Admissions – Physics & Astronomy (Direct PhD / Master's)", [])
    assert not J.not_a_job("YMSC POSTDOCTORAL", ["Postdoctoral"])
    assert not J.not_a_job("Postdoctoral Research Assistant in Theoretical Particle Physics", ["POSTDOC"])


def test_same_ad_on_inspire_and_ajo_merged():
    fresh = {
        "inspire:1": {"id": "inspire:1", "source": "INSPIRE", "title": "Postdoctoral Research Assistant in Theoretical Particle Physics",
                      "institution": "U. Oxford (main)", "deadline": "2027-01-04", "fields": ["hep-ph"], "apply": "", "summary": ""},
        "ajo:2": {"id": "ajo:2", "source": "AJO", "title": "Postdoctoral Research Assistant in Theoretical Particle Physics",
                  "institution": "University of Oxford, Theoretical Physics", "deadline": "2027-01-04", "fields": ["Particle Theory"],
                  "url": "https://academicjobsonline.org/ajo/jobs/2"},
        "ajo:3": {"id": "ajo:3", "source": "AJO", "title": "Postdoctoral Research Assistant in Theoretical Particle Physics",
                  "institution": "University of Durham", "deadline": "2027-01-04", "fields": [], "url": "u3"},
    }
    J.merge_duplicates(fresh)
    assert set(fresh) == {"inspire:1", "ajo:3"}
    assert fresh["inspire:1"]["ajo"] == "https://academicjobsonline.org/ajo/jobs/2"
    assert fresh["inspire:1"]["also"] == ["ajo:2"]


# --- reference letters
BOLOGNA = ("Applications must contain a cover letter with the names and email addresses of three referees. Letters of recommendation: "
           "Applicants should arrange for three referees to send their recommendation letters directly to michele.lucente@unibo.it. "
           "The referees must use the following exact email subject line : surname_name_darkshuntpd2027_referee Importantly, surname and name must identify the applicant.")


def test_inspire_letter_address_wins_over_text():
    d = J.letters_for_inspire({"emails": ["christin.wilson@itp.uni-hannover.de"]},
                              "Questions to elina.fuchs@itp.uni-hannover.de. Ask 3 referees to send their confidential letters of recommendation to christin.wilson@itp.uni-hannover.de")
    assert d["via"] == "email" and d["detail"].startswith("by e-mail to christin.wilson@itp.uni-hannover.de") and d["n"] == "3"


def test_referees_send_letters_themselves_with_subject_line():
    d = J.letters_for_inspire({"emails": ["michele.lucente@unibo.it"]}, BOLOGNA)
    assert d["via"] == "email" and d["n"] == "3"
    assert "subject line: surname_name_darkshuntpd2027_referee" in d["detail"]
    assert J.letters_from_text(BOLOGNA)["via"] == "email"  # even without INSPIRE's field


def test_inspire_letter_urls():
    assert J.letters_for_inspire({"urls": [{"value": "https://academicjobsonline.org/ajo/jobs/33264"}]}, "")["via"] == "ajo"
    d = J.letters_for_inspire({"urls": [{"value": "https://academicjobsonline.org/ajo/edelivery/5490"}]}, "")
    assert d["via"] == "ajo" and "eDelivery" in d["detail"]
    d = J.letters_for_inspire({"urls": [{"value": "https://jobs-postdoc.itp.phys.ethz.ch/"}]}, "")
    assert d["via"] == "portal" and "jobs-postdoc.itp.phys.ethz.ch" in d["detail"]


def test_up_to_three_references_means_names_now():
    d = J.letters_from_text("Fill in the form with your CV and the names and e-mail contacts of up to three references.")
    assert d["via"] == "request" and d["n"] == "3"


def test_no_field_no_text_still_not_stated():
    assert J.letters_for_inspire(None, "We offer a two-year position.")["detail"] == "not stated in the ad"


def test_referee_subject_line_preferred_over_applicant_one():
    t = ("Send your application using the following exact email subject line: surname_name_darkshuntpd2027 . Letters of recommendation: applicants should arrange for three referees "
         "to send their letters directly to michele.lucente@unibo.it. The referees must use the following exact email subject line : surname_name_darkshuntpd2027_referee")
    assert J.letters_for_inspire({"emails": ["michele.lucente@unibo.it"]}, t)["detail"].endswith("subject line: surname_name_darkshuntpd2027_referee")


def test_generic_titles_with_different_deadlines_not_merged():
    fresh = {"inspire:1": {"id": "inspire:1", "source": "INSPIRE", "title": "Postdoctoral Research Associate", "institution": "Technion",
                           "deadline": "2026-12-31", "fields": [], "apply": "", "summary": ""},
             "ajo:2": {"id": "ajo:2", "source": "AJO", "title": "Postdoctoral Research Associate", "institution": "Technion, Physics",
                       "deadline": "2027-01-08", "fields": [], "url": "u"}}
    J.merge_duplicates(fresh)
    assert set(fresh) == {"inspire:1", "ajo:2"}


def test_later_mention_of_subject_line_is_ignored():
    t = ("The referees must use the following exact email subject line : surname_name_darkshuntpd2027_referee . "
         "Applications or reference letters sent with an incorrect subject line or without an attachment may not be processed.")
    assert J.letters_for_inspire({"emails": ["a@b.it"]}, t)["detail"].endswith("subject line: surname_name_darkshuntpd2027_referee")
