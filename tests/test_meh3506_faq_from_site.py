"""MEH-3506: the questions a business already answered on its own website,
offered to the owner (services/faq_site_import.py). No test reaches the
network: the fetch is a stub that returns pages by URL."""

import json
from uuid import uuid4

import pytest

from app.limits import MAX_FAQS
from app.models.producer_faqs import FAQ_ANSWER_MAX, ProducerFaq
from app.services import faq_site_import as site
from app.services.outside_fetch import FetchRefused, Page
from conftest import auth_header, make_producer, make_user

HOME = "https://bakery.example.co.il/"
FAQ = "https://bakery.example.co.il/faq"


def _ld(*pairs):
    node = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
            for q, a in pairs
        ],
    }
    return f'<script type="application/ld+json">{json.dumps(node, ensure_ascii=False)}</script>'


def _fetch(pages):
    asked = []

    def fetch(url):
        asked.append(url)
        if url not in pages:
            raise FetchRefused("http_404")
        return Page(url=url, status=200, content_type="text/html; charset=utf-8", body=pages[url].encode())

    fetch.asked = asked
    return fetch


def _pairs(rows):
    return [(r.question, r.answer) for r in rows]


# ---------- what counts as a question on the page ----------


def test_json_ld_keeps_lines_and_drops_markup():
    rows, _ = site.read_questions(_ld(("יש משלוחים?", "<p>כן, <b>לחיפה</b>.</p><p>ביום שישי.</p>")))
    assert _pairs(rows) == [("יש משלוחים?", "כן, לחיפה.\nביום שישי.")]


def test_details_with_question_only():
    html = (
        "<details><summary><h3>יש חניה?</h3><svg><title>x</title></svg></summary><div><h4>כן</h4><p>ליד השער.</p></div></details>"
        "<details><summary>תפריט</summary><p>חלות</p></details>"
        "<p>סוף העמוד</p>"
    )
    rows, _ = site.read_questions(html)
    assert _pairs(rows) == [("יש חניה?", "כן\nליד השער.")]


def test_headings_count_only_on_an_faq_page():
    html = "<h2>רוצים להזמין?</h2><p>כתבו לנו.</p><h2>עלינו</h2><p>מאפייה.</p><h3>יש חניה?</h3><p>כן.</p><footer>טלפון</footer>"
    assert site.read_questions(html)[0] == []
    rows, _ = site.read_questions(html, faq_page=True)
    assert _pairs(rows) == [("רוצים להזמין?", "כתבו לנו."), ("יש חניה?", "כן.")]
    assert len(site.read_questions(f"<title>שאלות נפוצות</title>{html}")[0]) == 2


@pytest.mark.parametrize(
    "html",
    [
        # The usual accordion: the question is a button inside its heading.
        "<h3><button>יש חניה?<svg><title>חץ</title></svg></button></h3><div>כן.<button>העתקה</button></div>",
        "<details><summary><button>יש חניה?</button></summary>כן.</details>",
        "<h3>יש חניה?</h3><svg><title>חץ</title></svg><p>כן.</p>",
        # The answer ends with its part of the page.
        "<main><h2>יש חניה?</h2><p>כן.</p></main><div>כל הזכויות שמורות</div>",
        "<h2>יש חניה?</h2><p>כן.</p><aside>עוד</aside>",
        "<section><h2>יש חניה?</h2></section><section><p>כן.</p></section>",
    ],
)
def test_markup_around_a_question(html):
    assert _pairs(site.read_questions(html, faq_page=True)[0]) == [("יש חניה?", "כן.")]


@pytest.mark.parametrize("q", ["<button><h3>{}</h3></button>", "<h3><button>{}</button></h3>", "<button><h3>{}</h3>"])
def test_every_question_of_an_accordion_is_read(q):
    html = "".join(f"{q.format(t)}<div>כן.</div>" for t in ("א?", "ב?", "ג?"))
    assert [r.question for r in site.read_questions(html, faq_page=True)[0]] == ["א?", "ב?", "ג?"]


# Many sites build the accordion with no heading at all: the question is only a
# link that leads nowhere, or a button (seen on a live bakery site, 23/12).
FOLD = '<li><a href="{}"><span>{} ?</span><i></i></a><div><p>כן, <a href="#">כאן</a>.</p><ul><li>ליד השער</li></ul></div></li>'


@pytest.mark.parametrize("href", ["javascript:void(0);", "#", "#q1"])
def test_a_question_that_is_only_a_link_or_a_button(href):
    html = f"<ul>{FOLD.format(href, 'א')}{FOLD.format(href, 'ב')}</ul><div>כל הזכויות שמורות</div>"
    assert site.read_questions(html)[0] == []
    rows, _ = site.read_questions(html, faq_page=True)
    assert _pairs(rows) == [("א?", "כן, כאן.\nליד השער"), ("ב?", "כן, כאן.\nליד השער")]
    html = "<button>א?</button><div>כן.<button>העתקה</button></div><button>ב?</button><div>לא.</div><footer>טלפון</footer>"
    assert _pairs(site.read_questions(html, faq_page=True)[0]) == [("א?", "כן."), ("ב?", "לא.")]


TOC = '<ul><li><a href="#a">א?</a></li><li><a href="#b">ב?</a></li></ul><p>מבוא</p>'


@pytest.mark.parametrize(
    ("html", "expected"),
    [
        (TOC + "<h2>א?</h2><p>כן.</p><h2>ב?</h2><p>לא.</p>", [("א?", "כן."), ("ב?", "לא.")]),
        # Numbered headings are other words, so the list must not answer «ב?» itself.
        (TOC + "<h2>1. א?</h2><p>כן.</p><h2>2. ב?</h2><p>לא.</p>", [("1. א?", "כן."), ("2. ב?", "לא.")]),
        (TOC + "<p><b>א?</b></p><p>כן.</p><p><b>ב?</b></p><p>לא.</p>", []),
    ],
)
def test_a_list_of_links_to_the_questions_is_not_the_answers(html, expected):
    assert _pairs(site.read_questions(html, faq_page=True)[0]) == expected


@pytest.mark.parametrize(
    ("html", "answer"),
    [
        ("<h3>א?</h3><p>כן.</p><button>זה עזר לכם?</button><p>גם בשישי.</p>", "כן.\nגם בשישי."),
        ('<h3>א?</h3><p>כן.</p><p><a href="#contact">צריכים עזרה?</a></p>', "כן.\nצריכים עזרה?"),
        ("<details><summary>א?</summary><p>כן.</p><button>העתקת קישור</button></details>", "כן."),
        ('<h3>א?</h3><a name="x"><p>כן.</p><p>גם בשישי.</p></a>', "כן.\nגם בשישי."),
        ("<ol><li><h3>א?</h3></li></ol><p>יש:</p><ul><li>לחם</li><li>חלה</li></ul>", "יש:\nלחם\nחלה"),
    ],
)
def test_what_is_inside_an_answer_does_not_cut_it(html, answer):
    assert _pairs(site.read_questions(html, faq_page=True)[0]) == [("א?", answer)]


def test_an_icon_title_is_not_the_page_title():
    html = "<title>שאלות נפוצות</title><svg><title>חץ</title></svg><h2>יש חניה?</h2><p>כן.</p>"
    assert len(site.read_questions(html)[0]) == 1


def test_a_huge_page_is_read_only_in_part(monkeypatch):
    seen = []
    real = site.sanitize_text
    monkeypatch.setattr(site, "sanitize_text", lambda text, n: seen.append(len(text)) or real(text, n))
    site.read_questions("".join(f"<details><summary>ש{i}?</summary>{'א' * 500}</details>" for i in range(200)))
    assert len(seen) == 2 * site._MAX_PAIRS
    seen.clear()
    # MEH-4891: long answers also share one limit for the whole page.
    site.read_questions("".join(f"<details><summary>ש{i}?</summary>{'א' * 30_000}</details>" for i in range(200)))
    assert max(seen) == site._RAW_ANSWER_MAX
    assert sum(seen) <= site._RAW_PAGE_MAX + site._RAW_ANSWER_MAX


def test_a_json_ld_answer_is_cut_before_it_is_read():
    """MEH-4891: the same limits hold for the questions in the page's data."""
    pairs = list(site._from_json_ld([_ld(("יש חניה?", "א" * 50_000)).split(">", 1)[1].rsplit("<", 1)[0]]))
    assert [len(answer) for _, answer in pairs] == [site._RAW_ANSWER_MAX]


def test_indentation_does_not_use_up_an_answer():
    """MEH-4891: a deeply indented page keeps the end of its answer."""
    rows = "".join(f"\n{' ' * 400}<div>\n{' ' * 400}<span>מילה</span></div>" for _ in range(40))
    html = f"<details><summary>א?</summary>{rows}<p>סוף.</p></details>"
    assert _pairs(site.read_questions(html)[0])[0][1].endswith("סוף.")


def test_an_answer_buffer_holds_text_only_and_is_bounded():
    """MEH-4891: empty blocks before an answer are not collected."""
    reader = site._FaqReader()
    reader.feed("<h3>א?</h3>" + "<br> " * 50)
    assert reader._buf == []
    reader.feed("כן." + "<br>ב" * site._RAW_ANSWER_MAX)
    assert sum(map(len, reader._buf)) == site._RAW_ANSWER_MAX


def test_one_question_written_twice_is_offered_once():
    html = _ld(("יש חניה?", "כן.")) + "<details><summary>יש חניה ?</summary>כן.</details>"
    assert len(site.read_questions(html)[0]) == 1


def test_a_long_answer_is_cut_at_a_sentence_and_marked():
    long = "משפט ראשון שלם. " * 60
    rows, _ = site.read_questions(_ld(("איך?", long), ("מתי?", "מחר.")))
    assert rows[0].shortened and rows[0].answer.endswith("שלם.")
    assert FAQ_ANSWER_MAX // 3 < len(rows[0].answer) <= FAQ_ANSWER_MAX
    assert not rows[1].shortened


@pytest.mark.parametrize(
    "html",
    ["", "<details><summary>?</summary>כן</details>", "<details><summary>יש חניה?</summary></details>",
     _ld(("א" * 300 + "?", "כן")), '<script type="application/ld+json">{"@type":"Question","name":5}</script>',
     '<script type="application/ld+json">[[[</script>', "<h2>יש?"],
)  # fmt: skip
def test_nothing_usable_is_an_empty_list(html):
    assert site.read_questions(html, faq_page=True)[0] == []


# ---------- which pages are read ----------


@pytest.mark.parametrize("href", ["/faq", "faq", FAQ, "https://www.bakery.example.co.il/faq"])
def test_the_faq_page_is_read_when_the_home_page_has_none(href):
    url = "https://www.bakery.example.co.il/faq" if "www" in href else FAQ
    fetch = _fetch({HOME: f'<a href="{href}">שאלות נפוצות</a>', url: "<h2>יש חניה?</h2><p>כן.</p>"})
    status, rows = site.from_site("bakery.example.co.il/", [], fetch)
    assert (status, _pairs(rows)) == ("found", [("יש חניה?", "כן.")])
    assert fetch.asked == [HOME, url]


@pytest.mark.parametrize(
    "href", ["https://other.example.com/faq", "http://127.0.0.1/faq", "#faq", "/", "javascript:faq()", "mailto:faq@x.co"]
)
def test_only_another_page_of_the_same_site_is_followed(href):
    fetch = _fetch({HOME: f'<a href="{href}">FAQ</a>'})
    assert site.from_site(HOME, [], fetch) == ("none", [])
    assert fetch.asked == [HOME]


def test_a_link_inside_the_home_page_does_not_hide_the_faq_page():
    fetch = _fetch({HOME: '<a href="#faq">FAQ</a><a href="/faq">FAQ</a>', FAQ: "<h2>יש חניה?</h2><p>כן.</p>"})
    assert site.from_site(HOME, [], fetch)[0] == "found"


def test_a_shared_host_is_not_read_and_a_platform_faq_is_not_hers():
    fetch = _fetch({"https://mypips.app/sandraperot": '<a href="/faq">FAQ</a>'})
    assert site.from_site("https://www.instagram.com/bakery", [], fetch) == ("none", [])
    assert site.from_site(None, [], fetch) == ("none", [])
    assert fetch.asked == []
    assert site.from_site("https://mypips.app/sandraperot", [], fetch) == ("none", [])
    assert len(fetch.asked) == 1


def test_what_is_here_already_is_not_offered_and_the_list_is_capped():
    fetch = _fetch({HOME: _ld(*((f"שאלה {n}?", "כן.") for n in range(MAX_FAQS + 5)))})
    status, rows = site.from_site(HOME, ["שאלה 0"], fetch)
    assert status == "found" and len(rows) == MAX_FAQS and rows[0].question == "שאלה 1?"
    one = _fetch({HOME: _ld(("יש חניה?", "כן."))})
    assert site.from_site(HOME, ["יש  חניה"], one) == ("all_here", [])


def test_a_site_that_fails_never_raises():
    assert site.from_site(HOME, [], _fetch({})) == ("unread", [])

    def broken(url):
        raise RuntimeError("boom")

    assert site.from_site(HOME, [], broken) == ("unread", [])


# ---------- the route ----------


def _owner(db, website=HOME, kind=None):
    producer = make_producer(db, name=f"אתר {uuid4().hex[:6]}")
    producer.website = website
    if kind:
        producer.kind = kind
    user = make_user(db, role="producer", email=f"w-{uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    db.commit()
    return producer, user


def test_route_reads_her_own_address_and_saves_nothing(client, db, monkeypatch):
    producer, user = _owner(db)
    db.add(ProducerFaq(producer_id=producer.id, question="יש חניה?", answer="כן"))
    db.commit()
    seen = []

    def fake(website, existing):
        seen.append((website, existing))
        return "found", [site.SiteFaq("יש משלוחים?", "כן.", False)]

    monkeypatch.setattr(site, "from_site", fake)
    r = client.post(
        "/producers/me/faqs/from-site", json={"url": "https://evil.example"}, headers=auth_header(user)
    )
    assert r.status_code == 200, r.text
    assert r.json() == {
        "status": "found",
        "items": [{"question": "יש משלוחים?", "answer": "כן.", "shortened": False}],
    }
    assert seen == [(HOME, ["יש חניה?"])]
    db.expire_all()
    assert db.query(ProducerFaq).filter(ProducerFaq.producer_id == producer.id).count() == 1


def test_route_refuses_a_guest_a_customer_and_an_organizer(client, db, monkeypatch):
    monkeypatch.setattr(site, "from_site", lambda *a: pytest.fail("the site was read"))
    assert client.post("/producers/me/faqs/from-site").status_code == 401
    customer = make_user(db, email=f"c-{uuid4().hex[:8]}@example.com")
    assert client.post("/producers/me/faqs/from-site", headers=auth_header(customer)).status_code == 403
    _, organizer = _owner(db, kind="organizer")
    assert client.post("/producers/me/faqs/from-site", headers=auth_header(organizer)).status_code == 403
