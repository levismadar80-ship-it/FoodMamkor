"""Unit tests for app.services.sanitization.sanitize_text (MEH-329).

Behavior lock. Since MEH-3317 the output is plain text (entities decoded,
tags stripped until stable). If a change here alters any output, verify no
stored value can open a tag before updating an assertion.
"""
import random
import re
import time

import pytest

from app.services import sanitization
from app.services.sanitization import sanitize_text


def test_strips_script_tags():
    # The tag wrappers go, the inner text stays. The result is a literal string, not executable
    # code — XSS-safe. Behavior lock per MEH-329 plan.
    assert sanitize_text("<script>alert(1)</script>hello") == "alert(1)hello"


def test_strips_img_onerror():
    assert sanitize_text('<img src=x onerror=alert(1)>') is None


def test_preserves_hebrew():
    assert sanitize_text("שלום עולם") == "שלום עולם"


def test_preserves_emoji():
    assert sanitize_text("מצוין 🌿") == "מצוין 🌿"


def test_preserves_punctuation():
    assert sanitize_text("מחיר: ₪50, איכות!") == "מחיר: ₪50, איכות!"


def test_max_length():
    long = "א" * 2000
    out = sanitize_text(long, max_length=1000)
    assert out is not None
    assert len(out) == 1000


def test_none_passes():
    assert sanitize_text(None) is None


def test_empty_string():
    assert sanitize_text("") is None


def test_only_html_returns_none():
    assert sanitize_text("<script></script>") is None


def test_entity_smuggled_tags_are_stripped_not_revived():
    # MEH-3317: output is plain text now, so entities are decoded — and a tag
    # written as entities must not come back to life after decoding. The loop
    # strips it on the next pass.
    assert sanitize_text("&lt;b&gt;bold&lt;/b&gt;") == "bold"
    assert sanitize_text("&lt;img src=x onerror=alert(1)&gt;") is None
    assert "<" not in (sanitize_text("&amp;lt;script&amp;gt;x") or "")


def test_ampersand_and_angle_brackets_are_stored_as_typed():
    # MEH-3317: «&» was stored as «&amp;» and shown that way on the site.
    assert sanitize_text("קפה & מאפה") == "קפה & מאפה"
    assert sanitize_text("Crust & Crumb") == "Crust & Crumb"
    assert sanitize_text("5 < 6 > 4") == "5 < 6 > 4"


def test_tags_still_stripped_with_text_around_them():
    assert sanitize_text("<b>x</b> & co") == "x & co"


def test_an_unclosed_tag_is_never_stored_as_a_raw_tag_opener():
    # Reviewer finding on #4711: stripping leaves "<img …" with no ">" as text,
    # so after decoding it would be a raw tag opener. It stays encoded.
    out = sanitize_text("<img src=x onerror=alert(1)")
    assert out is None or "<img" not in out


def test_max_length_counts_plain_characters():
    # 500 bare "<" used to become 2000 chars of "&lt;"; now each is one char.
    out = sanitize_text("<" * 500 + " a", max_length=500)
    assert out is not None and len(out) <= 500


def test_strips_script_close_tag():
    # Locks the JSON-LD safety chain: if a producer field reaches a
    # <script type="application/ld+json"> tag via JSON.stringify, the
    # presence of "</script>" in stored text would let an attacker break
    # out of the script context. Sanitization at write strips both the
    # leading "</script>" and the inner "<script>...</script>".
    assert sanitize_text("</script><script>alert(1)</script>") == "alert(1)"


@pytest.mark.parametrize("cap", [100, 1000, 10_000])
def test_long_text_is_cut_before_it_is_cleaned(monkeypatch, cap):
    """MEH-4891: cleaning costs time per character, so it never sees more than
    a small multiple of what will be kept."""
    seen = []
    real = sanitization._one_pass
    monkeypatch.setattr(
        sanitization, "_one_pass", lambda text: seen.append(len(text)) or real(text)
    )
    assert sanitize_text("א" * (cap * 10 + 5000), max_length=cap) == "א" * cap
    assert max(seen) <= cap * 2 + 2000


def test_markup_around_a_short_value_still_leaves_the_value():
    assert sanitize_text("<b>" * 300 + "דבש", max_length=100) == "דבש"


@pytest.mark.parametrize(
    "typed, kept",
    [
        ("<p>לחם</p><p>חלה</p>", "לחם\nחלה"),  # pasted paragraphs stay apart
        ("א\r\nב", "א\nב"),
        ("דבש\x00\x01", "דבש"),  # NUL reaches PostgreSQL as a 500
        ("<\x00b>דבש", "דבש"),  # a hidden character does not hide a tag
        ("https://a.co/?a=1&copy=2", "https://a.co/?a=1&copy=2"),
        ("&notit; R&D; &copy; &#8362;", "&notit; R&D; © ₪"),
        ('<a title="א>ב">דבש</a>', "דבש"),
        ("<!-- הערה > כאן -->דבש", "דבש"),
        (
            "<!--[if gte mso 9]><xml><w:View>Normal</w:View></xml><![endif]--><p>לחם</p>",
            "לחם",  # a paste from Word
        ),
        ("א<br>ב<div>ג</div><li>ד</li>", "א\nב\nג\nד"),
        ('<a title="א>דבש', "דבש"),  # a quote that never closes
        ("&amp;amp;lt;b&amp;amp;gt;דבש", "דבש"),
        ("<scr<b>ipt>alert(1)</scr</b>ipt>", "alert(1)"),  # rebuilt by stripping
        ("10<20, לחם <3", "10<20, לחם <3"),
    ],
)
def test_what_is_kept_of_what_was_typed(typed, kept):
    assert sanitize_text(typed) == kept


def test_an_entity_of_thousands_of_digits_is_plain_text():
    typed = "&#" + "9" * 4400 + ";"
    assert sanitize_text(typed, max_length=10_000) == typed


def test_text_that_never_settles_is_kept_encoded():
    typed = "&" + "amp;" * 9 + "lt;b&" + "amp;" * 9 + "gt;"
    out = sanitize_text(typed)
    assert out is not None and out.startswith("&amp;")


def test_no_mix_of_pieces_ever_starts_a_tag():
    pieces = (
        "<b> </b> <script> <img <!-- --> </ <? <! < > & &lt; &gt; &amp; &#60; &#x3c; "
        "&lt &amp;lt; ' \" = / \x00 \n דבש <a\thref=\"x>y\"> onerror=x>"
    ).split(" ")
    pick = random.Random(4467)
    for _ in range(20_000):
        typed = "".join(pick.choice(pieces) for _ in range(pick.randint(1, 10)))
        out = sanitize_text(typed) or ""
        assert not re.search(r"<[A-Za-z/!?]", out), (typed, out)


@pytest.mark.parametrize(
    "piece", ["<a", '<a"', "<!--", "&lt;", "<", "<a'x'", "&#60;", "<!--" + "-" * 40]
)
def test_a_text_built_to_be_slow_is_not(piece):
    """The library this replaced was flagged for text that takes seconds."""
    start = time.process_time()
    sanitize_text(piece * 10_000, max_length=10_000)
    assert time.process_time() - start < 0.5
