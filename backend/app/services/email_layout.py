"""
Module:   email_layout
Purpose:  The ONE branded frame every email is sent in (MEH-3587). Logo on the
          public origin, white card on the site's warm background, RTL,
          viewport, the green heading bar, the «צוות מהמקור» footer.
          `frame()` is used by the hand-built HTML templates; `text_to_html()`
          turns a plain-text body into the same frame, so an email that only
          has text still arrives designed, and a «label: URL» line becomes a
          button instead of a raw address.
Touches:  nothing (pure string building).
Does NOT: send (services/email.py does, and calls text_to_html() for every
          send that has no html), decide copy, or change the text part — the
          plain-text body still goes out exactly as written.
Related:  services/email.py::_deliver (the single place text_to_html runs),
          services/email_branding.py (the logo), services/registration_emails.py
          (_shell is this frame), tests/test_meh3587_email_layout.py
History:  MEH-3587 (creation; moved the frame here from
          registration_emails._shell, so there is one frame, not two);
          MEH-3621 (every hand-built template — auth, newsletter, rescue,
          weekly summary, admin approve/reject, reports, owner detach — now
          calls frame(); added footer_html, note_row and an optional body cell;
          tests/test_meh3621_email_frame_parts.py);
          MEH-4467 (lang: the same frame in another language, for a buyer who
          ordered on the English site)
"""

from __future__ import annotations

import re
from collections.abc import Iterator, Sequence
from html import escape as html_escape

from app.data.site_languages import DEFAULT_LANGUAGE, LANGUAGES
from app.market import MARKET
from app.services.email_branding import (
    BRAND,
    CARD_BG,
    CARD_BORDER,
    MUTED,
    PAGE_BG,
    SURFACE,
    TEXT,
    email_logo_html,
    email_signoff_html,
)
from app.services.hour_ranges import TAG, html_ranges_ltr, text_ranges_ltr
from app.services.latin_prefix import html_hyphen_before_latin

# A subject reads «מהמקור: X», «מהמקור — X» or «מהמקור - X» in the inbox; inside the email
# the logo already says «מהמקור», so the heading drops that prefix.
_BRAND_PREFIX = re.compile(r"^\s*מהמקור\s*[:—–-]\s*")
_URL = re.compile(r"https?://[^\s<>\"']+")
# «לדף העסק: https://…» at the end of a line, optionally after a sentence
# («…10:00–11:00. לאישור: https://…»): the words after the last sentence
# break and before the colon are the button label.
# A button label is a short call to action. Anything longer is a sentence
# (MEH-3587 review: «את כל השריונים… בלוח הבקרה:» became a 45-letter button);
# the sentence stays text and the address gets the generic label.
MAX_LABEL = 32
_TAIL_LABEL_URL = re.compile(
    r"(?:^|(?<=[.!?] ))(?P<label>[^.!?:：\n]{2,%d})\s*[:：]\s*(?P<url>https?://\S+)$"
    % MAX_LABEL
)
_SENTENCE_BREAK = re.compile(r"[.!?]\s")
_TRAILING_PUNCT = ".,;:!?…)]»\"'׳״"
# An opt-out is never the main action of an email, so it is never the filled
# button (the weekly summary's «להפסקת הסיכום השבועי»).
_OPT_OUT = re.compile(r"^(ל?הפסק|ל?הסר|ל?ביטול|לא רוצה|לא לשלוח)")

_STOP_LINE = re.compile(
    rf"(?P<label>(?:{_OPT_OUT.pattern})[^:\n]*):\s*(?P<url>https?://\S+)$"
)

# Copy for an address that had no words of its own in the text body.
BARE_URL_LABEL = LANGUAGES[DEFAULT_LANGUAGE].open_label
INLINE_URL_LABEL = LANGUAGES[DEFAULT_LANGUAGE].link_label
# Longer than this, the words that lead into a link are a paragraph.
MAX_LINK_WORDS = 70
# The frame's footer already signs «צוות מהמקור»; a text body that ends with
# the same sign-off would print it twice in the HTML part.
# The closing line of a plain-text letter: the frame signs under the card itself.
_SIGNOFFS = frozenset(language.team for language in LANGUAGES.values())


def frame(  # noqa: PLR0913 — the parts of one page, all but two optional
    heading: str,
    rows_html: str,
    button_html: str = "",
    footer_html: str = "",
    preheader: str = "",
    lang: str = DEFAULT_LANGUAGE,
) -> str:
    """The branded document. Every argument is already HTML.

    `rows_html` is the body text cell; pass "" when the email brings its own
    `<tr>` rows in `button_html` (a code box, a table). `footer_html` sits above
    the «צוות מהמקור» line (an unsubscribe link). MEH-3621.
    Hour ranges are kept in reading order here, for every email, and a Hebrew
    prefix gets its hyphen before a Latin name (MEH-4467).
    A document name, a heading and a second dir/lang are for screen readers and
    for mail apps that drop the outer tags (MEH-4069).
    A `lang` read from the left turns the whole document (_left_to_right).
    """
    heading, rows_html, button_html, footer_html = (
        keep_prices(html_ranges_ltr(html_hyphen_before_latin(part)))
        for part in (heading, rows_html, button_html, footer_html)
    )
    name = text_ranges_ltr(TAG.sub("", heading)).strip()
    # Nothing under the text (no button): it keeps its distance from the card's edge.
    below = 6 if button_html else 22
    body_row = (
        f'<tr><td style="padding:18px 22px {below}px;text-align:right;font-size:16px;color:{TEXT};line-height:1.8;">{rows_html}</td></tr>'
        if rows_html
        else ""
    )
    footer = f"{footer_html}<br>\n        " if footer_html else ""
    page = f"""\
<!DOCTYPE html>
<html dir="rtl" lang="{lang}">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>{name}</title></head>
<body style="margin:0;padding:0;background:{PAGE_BG};direction:rtl;font-family:Arial,Helvetica,sans-serif;">
<div dir="rtl" lang="{lang}">{_preheader_html(preheader)}<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:{PAGE_BG};padding:24px 12px;direction:rtl;font-family:Arial,Helvetica,sans-serif;">
  <tr><td align="center">
    <table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="max-width:520px;margin:0 auto;">
      <tr><td style="text-align:right;padding:0 4px 14px;">{email_logo_html(lang)}</td></tr>
      <tr><td style="background:{SURFACE};border-radius:14px;border:1px solid {CARD_BORDER};overflow:hidden;">
        <table width="100%" cellpadding="0" cellspacing="0" role="presentation">
          <tr><td style="background:{BRAND};color:{SURFACE};padding:18px 22px;text-align:right;font-size:19px;font-weight:bold;line-height:1.4;"><h1 style="margin:0;font-size:19px;font-weight:bold;line-height:1.4;color:{SURFACE};">{heading}</h1></td></tr>
          {body_row}
          {button_html}
        </table>
      </td></tr>
      <tr><td style="text-align:center;padding:14px 4px 0;font-size:12px;color:{MUTED};line-height:1.6;">{footer}{email_signoff_html(lang)}</td></tr>
    </table>
  </td></tr>
</table></div>
</body>
</html>"""
    return page if LANGUAGES[lang].rtl else _left_to_right(page)


_SIDES = {"right": "left", "left": "right"}
_ALIGN = re.compile(r"(?<=text-align:)(right|left)\b")
_FOUR_SIDES = re.compile(
    r"((?:padding|margin):){v} {v} {v} {v}(?=[;\"])".replace("{v}", r"([^\s;\"]+)")
)


def _left_to_right(page: str) -> str:
    """The finished right-to-left page, mirrored: what the CSS tool RTLCSS
    does to a stylesheet, on the few inline styles an email has. Inside tags
    only, so a word of the text is never touched. One place, so a block added
    to the frame later is mirrored too (tests/test_english_order_emails.py)."""

    def mirror(tag: str) -> str:
        tag = tag.replace('dir="rtl"', 'dir="ltr"')
        tag = tag.replace("direction:rtl", "direction:ltr")
        tag = _ALIGN.sub(lambda m: _SIDES[m.group(1)], tag)
        return _FOUR_SIDES.sub(r"\1\2 \5 \4 \3", tag)

    return "".join(
        mirror(part) if part.startswith("<") else part for part in TAG.split(page)
    )


# The line an inbox shows next to the subject (the «preheader»). Hidden in
# the body; without it the inbox shows whatever text comes first. Litmus /
# Postmark practice, MEH email-structure doc 13/12.
PREHEADER_MAX = 110


def _preheader_html(text: str) -> str:
    text = " ".join((text or "").split())[:PREHEADER_MAX]
    if not text:
        return ""
    return (
        '<div style="display:none;max-height:0;overflow:hidden;opacity:0;'
        f'mso-hide:all;font-size:1px;line-height:1px;color:{PAGE_BG};">'
        f"{html_escape(text_ranges_ltr(text))}</div>\n"
    )


# The details card (email-structure doc 13/12): two or more lines in a row
# shaped «תווית: ערך» and/or «2 × מוצר» are a summary, not a sentence, so they
# are drawn as a table, one fact per row, like the order emails of the big
# shops. A single such line stays text. The plain-text part is unchanged.
FIELD_LABEL_MAX = 20
_FIELD = re.compile(
    r"^(?P<label>[^.!?:：\n]{2,%d})[:：]\s+(?P<value>\S.*)$" % FIELD_LABEL_MAX
)
# «2 × חלה», or a weighed line («1.5 ק״ג עגבניות», product_order_copy.ITEM_WEIGHT_KG).
# Without the weighed form such a line fell out of the card and took no photo, so
# each photo after it stood beside the wrong item (MEH-4467, 26/12/2026).
_UNITS = "|".join(unit for language in LANGUAGES.values() for unit in language.units)
_ITEM = re.compile(rf"^(?:\d+\s*×|\d+(?:\.\d+)?\s(?:{_UNITS})\s)\s*\S")
# One digit is enough: the replacement keeps the digits before it, and `\d+` read
# a long run of digits again from each of them (CodeQL, 25/12).
_QUANTITY = re.compile(r"(\d) × (?=\S)")
_BULLET = re.compile(r"^-\s+(?P<text>\S.*)$")
_TOTAL_LABELS = (
    *(language.total for language in LANGUAGES.values()),
    *("סה״כ", 'סה"כ', "סך הכול", "סך הכל"),
)


def _field(line: str) -> tuple[str, str] | None:
    m = _FIELD.match(line)
    if not m or _URL.search(line) or _SENTENCE_BREAK.search(m.group("label") + " "):
        return None
    return m.group("label").strip(), m.group("value").strip()


_ABOUT = "|".join(re.escape(language.about) for language in LANGUAGES.values())
_ITEM_PRICE = re.compile(
    rf"^(?P<what>.+) · (?P<price>(?:{_ABOUT})?[\d.,]+ "
    + re.escape(MARKET.currency_symbol)
    # English writes the sign first (product_order_copy_en.ITEM_PRICE).
    + rf"|(?:{_ABOUT})?"
    + re.escape(MARKET.currency_symbol)
    + r"[\d.,]+)$"
)
ITEM_IMAGE_SIZE = 48


# A number and its currency sign. Used on text only, never inside a tag.
_PRICE = re.compile(rf"(\d) ({re.escape(MARKET.currency_symbol)})")


def keep_prices(html: str) -> str:
    """A price never breaks before its currency sign, in every email: frame()
    runs it on every part."""
    return "".join(
        part if part.startswith("<") else _PRICE.sub("\\1\u00a0\\2", part)
        for part in TAG.split(html)
    )


def keep_quantities(text: str) -> str:
    """«2 × חלה»: the line never breaks between the number, the × and the
    first word of the name (Fable's check of the emails, 24/12/2026)."""
    return _QUANTITY.sub("\\1\u00a0×\u00a0", text)


def _item_row(line: str, image: str | None) -> str:
    """One item: its photo when the sender gave one (https only, decorative:
    the name is right beside it, so alt=""), the name, and the line's price on
    the far side. The words stay text, so a mail app that blocks images still
    shows the whole list (email-structure doc 13/12)."""
    m = _ITEM_PRICE.match(line)
    what, price = (m.group("what"), m.group("price")) if m else (line, "")
    pic = (
        f'<td style="padding:6px 14px 6px 0;width:{ITEM_IMAGE_SIZE}px;vertical-align:middle;">'
        f'<img src="{html_escape(image)}" width="{ITEM_IMAGE_SIZE}" height="{ITEM_IMAGE_SIZE}" alt="" '
        f'style="display:block;border:0;border-radius:8px;object-fit:cover;"></td>'
        if image and image.startswith("https://")
        else ""
    )
    pad = "6px 10px" if pic else "6px 14px"
    return (
        '<tr><td colspan="2" style="padding:0;"><table width="100%" cellpadding="0" '
        f'cellspacing="0" role="presentation"><tr>{pic}'
        f'<td style="padding:{pad};font-size:16px;color:{TEXT};text-align:right;vertical-align:middle;">'
        f"{html_escape(keep_quantities(what))}</td>"
        f'<td style="padding:6px 14px;font-size:16px;color:{TEXT};text-align:left;'
        f'vertical-align:middle;white-space:nowrap;">{html_escape(price)}</td>'
        "</tr></table></td></tr>"
    )


def _card_html(
    entries: list[tuple[str, str | None, str]],
    images: Iterator[str | None],
) -> str:
    rows = []
    for kind, label, value in entries:
        if kind == "section":
            rows.append(
                f'<tr><td colspan="2" style="padding:10px 14px 4px;font-size:13px;'
                f'color:{MUTED};text-align:right;">{html_escape(value)}</td></tr>'
            )
        elif kind == "item":
            rows.append(_item_row(value, next(images, None)))
        else:
            total = (label or "").startswith(_TOTAL_LABELS)
            top = f"border-top:1px solid {CARD_BORDER};" if total else ""
            weight = "font-weight:bold;" if total else ""
            rows.append(
                f'<tr><td style="padding:7px 14px;{top}font-size:13px;color:{MUTED};'
                f'text-align:right;vertical-align:top;white-space:nowrap;width:1%;">'
                f"{html_escape(label or '')}</td>"
                f'<td style="padding:7px 14px;{top}{weight}font-size:16px;color:{TEXT};'
                f'text-align:right;vertical-align:top;">{html_escape(value)}</td></tr>'
            )
    return (
        '<table width="100%" cellpadding="0" cellspacing="0" role="presentation" '
        f'style="margin:0 0 16px;background:{CARD_BG};border:1px solid {CARD_BORDER};'
        f'border-radius:10px;direction:rtl;">{"".join(rows)}</table>'
    )


def _button_cell(url: str, label: str, primary: bool, display: str) -> str:
    e = html_escape
    fill, ink = (BRAND, SURFACE) if primary else (SURFACE, BRAND)
    return (
        f'<td align="center" bgcolor="{fill}" style="background:{fill};'
        f"border:2px solid {BRAND};border-radius:10px;"
        'mso-padding-alt:11px 28px;">'
        f'<a href="{e(url)}" style="display:{display};background:{fill};'
        f"color:{ink};text-decoration:none;font-size:16px;line-height:22px;font-weight:bold;"
        f'padding:11px 28px;border-radius:8px;">{e(label)}</a></td>'
    )


_BUTTON_TABLE = (
    '<table role="presentation" align="center" cellpadding="0" cellspacing="0"'
    ' style="margin:0 auto;border-collapse:separate;">'
)


def button_table(url: str, label: str, primary: bool = True) -> str:
    """The button itself, for every email of ours. Classic Outlook (Word's
    engine) ignores padding on a link, so there the colour, the border and the
    space come from the table cell (`mso-padding-alt`), and elsewhere from the
    link, which keeps the whole button tappable (real-screens check 23/12).
    The line height is fixed: inherited, one button was 44px high under the
    text and 52px inside it (24/12)."""
    cell = _button_cell(url, label, primary, "inline-block")
    return f"{_BUTTON_TABLE}<tr>{cell}</tr></table>"


def _button_group(buttons: Sequence[tuple[str, str, bool]]) -> str:
    """Buttons that stand together share one table, so the longest label sets
    the width of all of them (24/12: two buttons, two widths). The gap is a
    row of its own because Outlook ignores border-spacing."""
    gap = (
        '<tr><td height="14" style="height:14px;font-size:0;line-height:14px;">'
        "&nbsp;</td></tr>"
    )
    rows = gap.join(f"<tr>{_button_cell(*b, 'block')}</tr>" for b in buttons)
    return (
        '<tr><td style="padding:8px 22px 8px;text-align:center;">'
        f"{_BUTTON_TABLE}{rows}</table></td></tr>"
    )


def button(url: str, label: str, primary: bool = True) -> str:
    """The button as a row of the frame's table."""
    return (
        '<tr><td style="padding:8px 22px 8px;text-align:center;">'
        f"{button_table(url, label, primary)}</td></tr>"
    )


def note_row(html: str) -> str:
    """A small muted row under the button: validity, «ignore if…», the raw link.
    MEH-3620: what the hand-built templates printed below their button."""
    if not html.strip():
        return ""
    return (
        f'<tr><td style="padding:6px 22px 18px;text-align:right;font-size:13px;'
        f'color:{MUTED};line-height:1.7;">{html}</td></tr>'
    )


def hi_line(first_name: str | None) -> str:
    """«היי דנה,», or «היי,» when there is no name to greet."""
    return f"היי {first_name}," if (first_name or "").strip() else "היי,"


def greeting_html(greeting: str) -> str:
    """«שלום דנה,» as the first line of the body, escaped here. A greeting is
    never the heading: the heading says what the email is about (screen survey
    23/12; tests/test_email_headings.py)."""
    return (
        f'<p style="color:{TEXT};font-size:16px;line-height:1.7;margin:0 0 12px;">'
        f"{html_escape(greeting)}</p>\n"
    )


def heading_from_subject(subject: str) -> str:
    return _BRAND_PREFIX.sub("", " ".join((subject or "").split())) or "מהמקור"


def _split_url(token: str) -> tuple[str, str]:
    """A URL glued to sentence punctuation: «…/x.» → («…/x», «.»)."""
    stripped = token.rstrip(_TRAILING_PUNCT)
    return stripped, token[len(stripped) :]


_ADDRESS = re.compile(r"[A-Za-z0-9-]\.[A-Za-z]{2}")


def _link_words(before: str, link_label: str) -> tuple[str, str]:
    """The words that say what a link opens: the sentence that leads into it
    («…נעצרה. אפשר להזמין שוב בעמוד של בית העסק: URL», «לא רוצים עדכונים?
    URL»). Returns (text before them, the words); no such sentence → `link_label`,
    which says nothing about where it goes (WCAG 2.4.4)."""
    lead = before.rstrip()
    if not lead.endswith((":", "：", "?")):
        return before, link_label
    start = max((m.end() for m in _SENTENCE_BREAK.finditer(lead)), default=0)
    words = lead[start:].rstrip(":：").strip()
    # Words that hold an address of their own could name one site and open another.
    if not 2 <= len(words) <= MAX_LINK_WORDS or _ADDRESS.search(words):
        return before, link_label
    return lead[:start], words


def _inline(line: str, link_label: str = INLINE_URL_LABEL) -> str:
    """Escape a line; any URL inside a sentence becomes a link on the words
    that lead into it."""
    out, last = [], 0
    for m in _URL.finditer(line):
        url, tail = _split_url(m.group(0))
        before, words = _link_words(line[last : m.start()], link_label)
        out.append(html_escape(before))
        out.append(
            f'<a href="{html_escape(url)}" style="color:{BRAND};font-weight:bold;">'
            f"{html_escape(words)}</a>{html_escape(tail)}"
        )
        last = m.end()
    out.append(html_escape(line[last:]))
    return "".join(out)


def _paragraphs(body: str) -> list[list[str]]:
    paras: list[list[str]] = [[]]
    for raw in (body or "").replace("\r\n", "\n").split("\n"):
        line = raw.strip()
        if not line:
            if paras[-1]:
                paras.append([])
            continue
        paras[-1].append(line)
    return [p for p in paras if p]


def _short_label(text: str) -> str | None:
    label = text.rstrip(":：").strip()
    if 2 <= len(label) <= MAX_LABEL and not _SENTENCE_BREAK.search(label + " "):
        return label
    return None


def _list_part(line: str, nxt: str) -> tuple[str, str | None, str] | None:
    """A «- » line is a list row, whatever it holds: «- X: Y» read as a fact drew
    one section of the morning digest as a table and the next as text. The line
    above the first row, when it is a title, is drawn as one."""
    if bullet := _BULLET.match(line):
        return ("bullet", None, bullet.group("text"))
    if _BULLET.match(nxt) and not _URL.search(line) and line[-1] not in ".:：?!":
        return ("heading", None, line)
    return None


def _fact_or_text(line: str, nxt: str) -> tuple[str, str | None, str]:
    """A line with no link: an order item, a section title, a fact, or text."""
    if _ITEM.match(line):
        return ("item", None, line)
    if line.endswith((":", "：")) and _ITEM.match(nxt) and _short_label(line):
        return ("section", None, line.rstrip(":：").strip())
    if (field := _field(line)) is not None:
        return ("field", field[0], field[1])
    return ("text", None, line)


def _actions(lines: list[str]) -> list[tuple[str, str | None, str]]:
    """Each line as ("text", None, line) or ("button", label, url), in order.

    Shapes: «label: URL» (alone or ending a sentence), «label:» then a URL
    line, and a bare URL line. A label that reads as a sentence stays text.
    """
    out: list[tuple[str, str | None, str]] = []
    i = 0
    while i < len(lines):
        line = lines[i]
        nxt = lines[i + 1] if i + 1 < len(lines) else ""
        if list_part := _list_part(line, nxt):
            out.append(list_part)
            i += 1
            continue
        tail = _TAIL_LABEL_URL.search(line)
        if tail and not _URL.search(tail.group("label")):
            before = line[: tail.start()].strip()
            if before:
                out.append(("text", None, before))
            out.append(
                (
                    "button",
                    tail.group("label").strip(),
                    _split_url(tail.group("url"))[0],
                )
            )
        elif line.endswith((":", "：")) and _URL.fullmatch(_split_url(nxt)[0] or "-"):
            label = _short_label(line)
            if label is None:
                out.append(("text", None, line))
            out.append(("button", label, _split_url(nxt)[0]))
            i += 1
        elif _URL.fullmatch(_split_url(line)[0] or "-"):
            out.append(("button", None, _split_url(line)[0]))
        else:
            out.append(_fact_or_text(line, nxt))
        i += 1
    return _lone_facts_as_text(out)


_CARD_KINDS = ("field", "item", "section")


def _lone_facts_as_text(
    entries: list[tuple[str, str | None, str]],
) -> list[tuple[str, str | None, str]]:
    """Lone descriptive fields stay prose. Order items keep their row
    formatting even in a one-item order."""
    out: list[tuple[str, str | None, str]] = []
    run: list[tuple[str, str | None, str]] = []

    def close() -> None:
        facts = sum(1 for k, _, _ in run if k in ("field", "item"))
        if facts >= 2 or any(kind == "item" for kind, _, _ in run):
            out.extend(run)
        else:
            for k, label, value in run:
                text = f"{label}: {value}" if k == "field" else value
                out.append(("text", None, text + (":" if k == "section" else "")))
        run.clear()

    for entry in entries:
        if entry[0] in _CARD_KINDS:
            run.append(entry)
            continue
        close()
        out.append(entry)
    close()
    return out


def _drop_signoff(paras: list[list[str]]) -> list[list[str]]:
    """Remove a closing «צוות מהמקור», in any language (and a «בברכה,» right above it) only."""
    if not paras or paras[-1][-1] not in _SIGNOFFS:
        return paras
    last = paras[-1][:-1]
    if last and last[-1].rstrip(",") in ("בברכה", "תודה"):
        last = last[:-1]
    return paras[:-1] + ([last] if last else [])


def _split_stop_links(
    paras: list[list[str]],
) -> tuple[list[list[str]], list[tuple[str, str]]]:
    """The «stop these emails» lines that close a reminder, after its sign-off:
    (the paragraphs before them, [(label, url)]). They go to the small print
    under the card, as in the weekly summary, never a button in the letter."""
    stops: list[tuple[str, str]] = []
    end = len(paras)
    while end:
        # Read the line itself: a label too long for a button is still a link.
        links = [_STOP_LINE.match(line) for line in paras[end - 1]]
        if not all(links):
            break
        stops = [(m["label"].strip(), m["url"]) for m in links if m] + stops
        end -= 1
    # Without a sign-off above them they belong to the letter itself.
    if not stops or not end or paras[end - 1][-1] not in _SIGNOFFS:
        return paras, []
    return paras[:end], stops


def _stop_link_html(label: str, url: str) -> str:
    return (
        f'<a href="{html_escape(url)}" style="color:{MUTED};'
        f'text-decoration:underline;">{html_escape(label)}</a>'
    )


class _BodyRows:
    """Collects the HTML rows of a plain-text body, one action at a time."""

    def __init__(self, item_images: Sequence[str | None], lang: str) -> None:
        self.open_label = LANGUAGES[lang].open_label
        self.link_label = LANGUAGES[lang].link_label
        self.rows: list[str] = []
        self.text: list[str] = []
        self.buttons: list[tuple[str, str, bool]] = []
        self.bullets: list[str] = []
        self.card: list[tuple[str, str | None, str]] = []
        self.first_text: list[str] = []
        self.primary_used = False
        self.images = iter(item_images)

    def flush(self) -> None:
        if self.card:
            self.rows.append(_card_html(self.card, self.images))
            self.card.clear()
        if self.text:
            self.rows.append(
                '<p style="margin:0 0 14px;">' + "<br>".join(self.text) + "</p>"
            )
            self.text.clear()
        if self.bullets:
            self.rows.append(
                '<ul style="margin:0 0 18px;padding:0 20px 0 0;">'
                + "".join(self.bullets)
                + "</ul>"
            )
            self.bullets.clear()
        if self.buttons:
            only = self.buttons[0]
            rows = (
                button(*only) if len(self.buttons) == 1 else _button_group(self.buttons)
            )
            self.rows.append(
                '<table width="100%" cellpadding="0" cellspacing="0" role="presentation" '
                f'style="margin:0 0 14px;">{rows}</table>'
            )
            self.buttons.clear()

    def _add_list_part(self, kind: str, value: str) -> None:
        if kind == "heading" or self.card or self.text or self.buttons:
            self.flush()
        if kind == "bullet":
            self.bullets.append(
                f'<li style="margin:0 0 6px;">{_inline(value, self.link_label)}</li>'
            )
        else:
            self.rows.append(
                f'<p style="margin:0 0 6px;font-weight:bold;">{_inline(value, self.link_label)}</p>'
            )

    def add(self, kind: str, label: str | None, value: str) -> None:
        if kind in _CARD_KINDS:
            if self.text or self.buttons:
                self.flush()
            self.card.append((kind, label, value))
            return
        if kind in ("bullet", "heading"):
            self._add_list_part(kind, value)
            return
        if self.card or self.bullets:
            self.flush()
        if kind == "text":
            if self.buttons:
                self.flush()
            if not self.first_text:
                self.first_text.append(value)
            self.text.append(_inline(value, self.link_label))
            return
        label = label or self.open_label
        primary = not self.primary_used and not _OPT_OUT.match(label)
        self.primary_used = self.primary_used or primary
        if self.text and not self.buttons:
            self.flush()
        self.buttons.append((value, label, primary))


def _last_block(html: str) -> str:
    """The last block drops its own space below: the card's 22px edge is
    enough (44px under a button here, 24 in the hand-built emails)."""
    return html.replace("margin:0 0 14px;", "margin:0;").replace(
        "padding:8px 22px 8px;", "padding:8px 22px 2px;"
    )


def text_to_html(
    subject: str,
    body: str,
    item_images: Sequence[str | None] = (),
    lang: str = DEFAULT_LANGUAGE,
) -> str:
    """The branded HTML part for an email written as plain text.

    Paragraphs keep their order; a link line becomes a button where it stood,
    so a button sits next to the sentence that introduced it. Item photos
    follow the order of item rows, with None for each item without a photo.
    """
    out = _BodyRows(item_images, lang)
    letter, stops = _split_stop_links(_paragraphs(body))
    for para in _drop_signoff(letter):
        if para == ["---"]:
            continue  # a divider of the plain text; the spacing divides here
        for kind, label, value in _actions(para):
            out.add(kind, label, value)
        out.flush()
    if out.rows:
        out.rows[-1] = _last_block(out.rows[-1])
    return frame(
        html_escape(heading_from_subject(subject)),
        "".join(out.rows),
        footer_html="<br>\n".join(_stop_link_html(*stop) for stop in stops),
        preheader=_URL.sub("", out.first_text[0]) if out.first_text else "",
        lang=lang,
    )
