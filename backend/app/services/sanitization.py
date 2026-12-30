"""HTML sanitization helper — defense-in-depth per ASVS V13 (MEH-329).

Returns PLAIN TEXT (MEH-3317): tags stripped, entities decoded, so «&» and a
bare «<» are stored as typed. It is never HTML — every sink must encode it on
output (React does; HTML emails use html_escape; JSON-LD uses the escaping
serializer in frontend/lib/seo.js). Never interpolate it into HTML raw.
"""

import html
import re
from html.entities import html5

# MEH-3317: we store plain text, never HTML: strip tags, decode entities,
# repeat until the text stops changing. The repeat is the security half — a
# single decode would turn the typed text "&lt;img onerror=…&gt;" into a live
# tag; the next pass strips it. Encoding is the job of each sink at render time
# (React, html_escape in every HTML email, the "<"-escaping JSON-LD serializer).
# No HTML library: nothing here lets a tag through, so there is nothing to
# parse. bleach did this until 12/2026; it is no longer developed.
_MAX_PASSES = 5
# A tag with its quoted values, or (quotes that never close) a tag up to its
# ">". Neither crosses another "<", so a scan is linear in the length of the
# text; what is nested goes in the next pass.
_MARKUP = re.compile(
    r"<[A-Za-z/!?](?:[^<>\"']|\"[^\"<]*\"|'[^'<]*')*>"
    r"|<[A-Za-z/!?][^<>]*>"
)
# A tag that starts a new line in a browser starts one here, so two pasted
# paragraphs don't run into each other.
_NEW_LINE_TAG = re.compile(
    r"<(?:address|article|aside|blockquote|br|dd|details|div|dl|dt|fieldset"
    r"|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre"
    r"|section|table|ul)\b",
    re.IGNORECASE,
)
# Characters nobody sees. PostgreSQL refuses the first of them, NUL, with a 500.
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
# Only an entity that ends in ";": html.unescape alone also decodes «&copy=2»
# inside a pasted web address. The digits have a limit because Python refuses
# to read a number of thousands of them.
_ENTITY = re.compile(r"&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]*);")


def _without_comments(text: str) -> str:
    """Word pastes a comment full of tags, so it goes whole, before the tags."""
    kept, at = [], 0
    while (start := text.find("<!--", at)) >= 0:
        end = text.find("-->", start + 4)
        if end < 0:
            break
        kept.append(text[at:start])
        at = end + 3
    return "".join(kept) + text[at:]


def _strip_markup(match: re.Match[str]) -> str:
    return "\n" if _NEW_LINE_TAG.match(match[0]) else ""


def _decode_entity(match: re.Match[str]) -> str:
    entity = match[0]
    known = entity[1] == "#" or entity[1:] in html5
    return html.unescape(entity) if known else entity


def _one_pass(text: str) -> str:
    """The text without its tags, one level of entities decoded."""
    seen = _CONTROL.sub("", text).replace("\r\n", "\n").replace("\r", "\n")
    bare = _MARKUP.sub(_strip_markup, _without_comments(seen))
    return _ENTITY.sub(_decode_entity, bare)


# Text that still opens a tag (an unclosed "<img src=x …" with no ">") is kept
# encoded, so no stored value ever begins a tag. A bare "<"
# ("5 < 6") is plain text and stays plain.
_TAG_OPENER = re.compile(r"<[A-Za-z/!?]")


def _raw_cap(max_length: int) -> int:
    """MEH-4891: how much raw text is worth cleaning for a result of
    `max_length`: twice that, plus room for markup around a short value."""
    return max_length * 2 + 2000


def sanitize_text(value: str | None, max_length: int = 1000) -> str | None:
    if value is None:
        return None
    text = value[: _raw_cap(max_length)]
    for _ in range(_MAX_PASSES):
        decoded = _one_pass(text)
        if decoded == text:
            break
        text = decoded
    else:
        # Never converged (deeply nested entity smuggling): keep it encoded —
        # safe in every sink, just ugly.
        text = html.escape(text, quote=False)
    if _TAG_OPENER.search(text):
        text = html.escape(text, quote=False)
    return text[:max_length].strip() or None


# What the email frame turns into a link or a button (services/email_layout.py).
_SCHEME = re.compile(r"https?://", re.IGNORECASE)
_WEB_LINK = re.compile(r"https?://\S*", re.IGNORECASE)

# A word that reads as a web address, with or without https://.
WEB_ADDRESS = re.compile(r"://|www\.|[a-z0-9-]\.[a-z]{2,}", re.IGNORECASE)

_BARE_DOMAIN_DOT = re.compile(r"(?<=[a-z0-9-])\.(?=[a-z0-9-]*[a-z]{2})", re.IGNORECASE)


def plain_name(value: str) -> str:
    """MEH-4900: a name as one line of words. A web address is never part of a
    name, and a name is shown inside our messages to other people."""
    return " ".join(_WEB_LINK.sub(" ", value).split())


def person_name(value: str) -> str:
    """plain_name for a person: a space after the dot of a bare «example.com»
    too, so a mail or chat app does not make it a link. A business may really
    be called by its site's name, so plain_name keeps that whole."""
    return _BARE_DOMAIN_DOT.sub(". ", plain_name(value))


def first_name_of(name: str | None) -> str:
    """The first word of a name for a greeting, "" when there is none. An older
    row can still hold an address, so it is cleaned here too (MEH-4900)."""
    words = plain_name(name or "").split()
    return next((w for w in words if not WEB_ADDRESS.search(w)), "")


def unlinked(text: str) -> str:
    """The same text with every web address left readable but not a link: the
    email frame links only an address that has its http(s):// (MEH-4900)."""
    while (shorter := _SCHEME.sub("", text)) != text:
        text = shorter  # taking one scheme out can join the halves of another
    return text
