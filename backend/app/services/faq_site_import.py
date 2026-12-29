# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3506 PR)
"""
Module:   faq_site_import
Purpose:  Find the questions and answers a business already wrote on its own
          website, so the owner can bring them over instead of typing again.
Touches:  the business's own website, through services/outside_fetch.py only
          (its home page and at most one page that looks like its FAQ). No
          DB, no AI, nothing stored.
Does NOT: save an answer: the owner reads each one, and it is saved by the
          normal route, with its AI check. Guess from free text: a question is
          one the page marks as such (FAQPage JSON-LD, <details>, or a heading
          or a button that ends in «?» on an FAQ page).
Related:  services/site_scan.py (the same reading for the business details) ·
          routers/producer_faqs.py (`/producers/me/faqs/from-site`).
History:  MEH-3506 (creation).
"""

from __future__ import annotations

import logging
import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from html.parser import HTMLParser
from itertools import islice
from typing import Literal
from urllib.parse import unquote, urljoin, urlsplit

from app.limits import MAX_FAQS
from app.models.producer_faqs import FAQ_ANSWER_MAX, FAQ_QUESTION_MAX
from app.services.business_identity import website_key
from app.services.outside_fetch import FetchRefused, Page, fetch_page
from app.services.sanitization import sanitize_text
from app.services.site_scan import _decode_page, _json_nodes, _types, normalize_url

logger = logging.getLogger(__name__)

# «unread»: the site did not answer or does not let us read it. «none»: it was
# read (or is no site of its own) and holds no questions. «all_here»: every
# question found is already on her Mehamakor page.
Status = Literal["found", "none", "all_here", "unread"]

_FAQ_LINK = re.compile(
    r"שאלות\s*(?:ו\s*תשובות|נפוצות)|שו\"ת|(?<![a-z])faqs?(?![a-z])|frequently.asked",
    re.I,
)
_HEADINGS = {"h2", "h3", "h4", "h5", "h6"}
_BLOCKS = {"p", "div", "li", "br", "tr", "ul", "ol", "section"}
_SKIPPED = {"script", "style", "noscript", "template", "svg", "select"}
_ENDS = {"footer", "nav", "form", "aside", "h1"}
# Closing one of these ends the answer: what follows is another part of the page.
_PARTS = {"main", "article", "section"}
# A link that only opens something on the same page.
_NOWHERE = re.compile(r"^\s*(?:#|javascript:|$)", re.I)
# Read at most this much: ten questions reach the owner (MAX_FAQS).
_MAX_PAIRS = 60
_RAW_ANSWER_MAX = 20_000
_RAW_QUESTION_MAX = 2000
# MEH-4891: and this much answer text from one page, all questions together.
_RAW_PAGE_MAX = 200_000
_SPACES = re.compile(r"\s+")
_LINE_END = re.compile(r"<(?:br|/p|/li|/div)\b[^<>]{0,200}>", re.I)


@dataclass(frozen=True)
class SiteFaq:
    question: str
    answer: str
    shortened: bool  # the site's answer is longer than ours may be


class _FaqReader(HTMLParser):
    """Links, JSON-LD, and question blocks: <details>, and headings."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.json_ld: list[str] = []
        self.links: list[tuple[str, str]] = []  # (href, text)
        self.title = ""
        self.details: list[tuple[str, str]] = []
        self.headed: list[tuple[str, str]] = []
        self._skip = 0
        self.toggled: list[tuple[str, str]] = []
        self._toggle: list[str] | None = None  # text of an open button or «#» link
        self._items = 0  # how deep in <li> we are, and where the question was
        self._item = 0
        self._ld = False
        self._href: str | None = None
        self._sink: str | None = None  # what the text being read belongs to
        self._question = ""
        self._buf: list[str] = []  # through _keep: empty until real text
        self._kept = 0  # how many characters _buf holds
        self._link_buf: list[str] = []
        self._kind = "headed"

    def _keep(self, text: str) -> None:
        """Adds to the text being read, up to what one answer may hold. A run
        of white space counts once (the page's own indentation is not text),
        and none is kept before the first word, so an empty _buf means that
        nothing was said yet."""
        text = _SPACES.sub(lambda m: "\n" if "\n" in m[0] else " ", text)
        if not self._buf:
            text, self._kept = text.lstrip(), 0
        elif self._buf[-1].endswith("\n"):
            text = text.lstrip()
        text = text[: _RAW_ANSWER_MAX - self._kept]
        if text:
            self._buf.append(text)
            self._kept += len(text)

    def _close_answer(self) -> None:
        if self._question and self._buf and self._sink == "answer":
            rows = {
                "details": self.details,
                "headed": self.headed,
                "toggled": self.toggled,
            }[self._kind]
            rows.append((self._question, "".join(self._buf)))
        self._question, self._buf, self._sink = "", [], None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {k: (v or "") for k, v in attrs}
        if tag == "script" and "ld+json" in a.get("type", "").lower():
            self._ld = True
            self.json_ld.append("")
            return
        if tag in _SKIPPED:
            self._skip += 1
        if self._skip:
            return  # an icon's own <title> is not the page's
        self._items += tag == "li"
        if self._opens_a_fold(tag, a):
            self._toggle = []
        elif tag in _HEADINGS or tag in ("summary", "title"):
            self._heading_opens(tag)
        elif tag in _ENDS or tag == "details":
            self._close_answer()
        elif tag in _BLOCKS and self._sink == "answer":
            self._keep("\n")
        if tag == "a" and a.get("href"):
            self._href, self._link_buf = a["href"].strip(), []

    def _opens_a_fold(self, tag: str, a: dict[str, str]) -> bool:
        """A button, or a link that leads nowhere, outside a heading: on many
        sites the question of an accordion is only that."""
        if tag != "button":
            nowhere = tag == "a" and "href" in a and _NOWHERE.match(a["href"])
            if not nowhere or self._in_details():
                return False
        # Inside a heading the button's text is the heading's own.
        return self._sink not in ("heading", "summary", "title")

    def _in_details(self) -> bool:
        return self._kind == "details" and self._sink == "answer"

    def _fold_closes(self, tag: str) -> None:
        text, self._toggle = "".join(self._toggle or []), None
        blank = not self._buf
        # «Did this help?» under an answer that has begun is part of the page.
        inside = self._in_details() or (
            self._kind == "headed"
            and self._sink == "answer"
            and bool(self._question)
            and not blank
        )
        if text.strip().endswith("?") and not inside:
            # Questions one after another with nothing between them are a list
            # of links to the answers further down, not the answers.
            listed = self._kind == "toggled" and self._sink == "answer" and blank
            self._close_answer()
            self._buf = [text]
            self._answer_starts("toggled")
            if listed:
                self._question = ""
        elif tag == "a" and self._sink == "answer":
            self._keep(text)  # a button's own word («copy») is not the answer

    def _heading_opens(self, tag: str) -> None:
        if self._sink == "summary":
            return  # a heading inside a <summary> is the same question
        if self._kind == "details" and self._sink == "answer" and tag != "summary":
            return  # a heading inside an open answer is part of it
        self._close_answer()
        self._sink = tag if tag in ("summary", "title") else "heading"
        self._buf, self._toggle = [], None  # a question inside a button is read

    def handle_endtag(self, tag: str) -> None:
        if tag == "script" and self._ld:
            self._ld = False
        elif tag in _SKIPPED:
            self._skip = max(0, self._skip - 1)
        elif self._skip:
            return
        elif tag in ("button", "a"):
            if self._toggle is not None:
                self._fold_closes(tag)
            if tag == "a" and self._href:
                self.links.append((self._href, "".join(self._link_buf)))
                self._href = None
        else:
            self._text_closes(tag)

    def _text_closes(self, tag: str) -> None:
        """An end tag that closes a title, a question or an answer."""
        own_item = tag == "li" and self._items == self._item
        self._items -= tag == "li" and self._items > 0
        ends = tag in _PARTS or own_item
        if ends and self._kind != "details" and self._sink == "answer":
            if self._buf:  # else the answer is in the next part
                self._close_answer()
            elif own_item:
                self._item = -1  # the answer comes after the question's own item
        elif tag == "title" and self._sink == "title":
            self.title, self._buf, self._sink = "".join(self._buf), [], None
        elif tag == "summary" and self._sink == "summary":
            self._answer_starts("details")
        elif tag in _HEADINGS and self._sink == "heading":
            self._answer_starts("headed")
        elif tag == "details":
            self._close_answer()
            self._kind = "headed"

    def _answer_starts(self, kind: str) -> None:
        text = " ".join("".join(self._buf).split())
        self._question = f"{text[:-1].rstrip()}?" if text.endswith("?") else ""
        self._item = self._items
        self._kind, self._buf, self._sink = kind, [], "answer"

    def handle_data(self, data: str) -> None:
        if self._ld:
            self.json_ld[-1] += data
        elif not self._skip:
            if self._toggle is not None:
                self._toggle.append(data)
            elif self._sink:
                self._keep(data)
            if self._href:
                self._link_buf.append(data)

    def close(self) -> None:
        super().close()
        self._close_answer()


def _from_json_ld(blocks: list[str]) -> Iterable[tuple[str, str]]:
    for block in blocks:
        for node in _json_nodes(block):
            if "question" not in _types(node):
                continue
            answer = node.get("acceptedAnswer")
            answer = answer[0] if isinstance(answer, list) and answer else answer
            text = answer.get("text") if isinstance(answer, dict) else None
            name = node.get("name")
            if isinstance(name, str) and isinstance(text, str):
                # The answer may carry its own markup; its lines are kept.
                yield name, _LINE_END.sub("\n", text[:_RAW_ANSWER_MAX])


def _answer_lines(text: str) -> str:
    rows = (" ".join(row.split()) for row in text.splitlines())
    return "\n".join(row for row in rows if row)


def _shorten(answer: str) -> str:
    """The first whole sentences that fit, else the first whole words."""
    head = answer[:FAQ_ANSWER_MAX]
    end = max(
        head.rfind(mark) for mark in (". ", "? ", "! ", ".\n", "?\n", "!\n", "\n")
    )
    if end > FAQ_ANSWER_MAX // 3:
        return head[: end + 1].strip()
    return head.rsplit(" ", 1)[0].strip()


def _offered(pairs: Iterable[tuple[str, str]]) -> list[SiteFaq]:
    out: dict[str, SiteFaq] = {}
    room = _RAW_PAGE_MAX
    for raw_question, raw_answer in islice(pairs, _MAX_PAIRS):
        if room <= 0:
            break
        room -= len(raw_question[:_RAW_QUESTION_MAX]) + len(raw_answer)
        question = " ".join(
            (
                sanitize_text(raw_question[:_RAW_QUESTION_MAX], _RAW_QUESTION_MAX) or ""
            ).split()
        )
        answer = _answer_lines(
            sanitize_text(raw_answer[:_RAW_ANSWER_MAX], _RAW_ANSWER_MAX) or ""
        )
        if not any(c.isalnum() for c in question) or len(question) > FAQ_QUESTION_MAX:
            continue
        if not any(c.isalnum() for c in answer):
            continue
        long = len(answer) > FAQ_ANSWER_MAX
        out.setdefault(
            same_question(question),
            SiteFaq(question, _shorten(answer) if long else answer, long),
        )
    return list(out.values())


def same_question(text: str) -> str:
    """Two spellings of one question compare equal: letters and digits only."""
    return "".join(c for c in text.lower() if c.isalnum())


def read_questions(
    html: str, *, faq_page: bool = False
) -> tuple[list[SiteFaq], list[str]]:
    """The page's questions, and the addresses of links that look like its FAQ
    page. Headings count only on an FAQ page: on a home page «רוצים להזמין?»
    is a slogan, not a question. Pure: no network."""
    reader = _FaqReader()
    reader.feed(html)
    reader.close()
    faq_page = faq_page or bool(_FAQ_LINK.search(reader.title))
    pairs = [*islice(_from_json_ld(reader.json_ld), _MAX_PAIRS), *reader.details]
    if faq_page:
        # Folds last: a table of contents is also links that end with «?», and
        # the question's own heading further down has the answer.
        pairs += [*reader.headed, *reader.toggled]
    links = [
        href
        for href, text in reader.links
        if _FAQ_LINK.search(f"{text} {unquote(href)}")
    ]
    return _offered(pairs), links


def _faq_page_url(home: str, link: str) -> str | None:
    """The link, when it is another page of the same site."""
    url = normalize_url(urljoin(home, link))
    if url is None or website_key(url) != website_key(home):
        return None
    here, there = urlsplit(home), urlsplit(url)
    same = (here.path.rstrip("/"), here.query) == (there.path.rstrip("/"), there.query)
    return None if same else url


def from_site(
    website: str | None,
    existing: Iterable[str],
    fetch: Callable[[str], Page] = fetch_page,
) -> tuple[Status, list[SiteFaq]]:
    """The questions on the business's website that are not on its Mehamakor
    page yet. Never raises for a site problem."""
    key = website_key(website)
    home = normalize_url(website or "")
    # An Instagram or Linktree link is no site of its own (website_key None).
    if key is None or home is None:
        return "none", []
    try:
        page = fetch(home)
        found, links = read_questions(_decode_page(page))
        # On an ordering platform the business is a path, so the platform's
        # own FAQ link is not hers.
        # A menu often links to «#faq» on the same page before the real page.
        near = (_faq_page_url(page.url, link) for link in links)
        url = next(filter(None, near), None) if not found and "/" not in key else None
        if url:
            found, _ = read_questions(_decode_page(fetch(url)), faq_page=True)
    except FetchRefused as exc:
        logger.info("faq from site: refused, reason=%s", exc.reason)
        return "unread", []
    except Exception:  # noqa: BLE001 -- the promise above: a site never crashes the caller
        logger.exception("faq from site: unexpected error")
        return "unread", []
    if not found:
        return "none", []
    here = {same_question(q) for q in existing}
    fresh = [row for row in found if same_question(row.question) not in here]
    return ("found", fresh[:MAX_FAQS]) if fresh else ("all_here", [])
