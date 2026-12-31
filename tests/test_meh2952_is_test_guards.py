"""MEH-2952 — three guards around `is_test` (Sapir's conditions, 11/11).

1. **include_test allowlist.** `is_business(include_test=True)` /
   `is_business_row(..., include_test=True)` keep test rows. Only the files in
   `INCLUDE_TEST_ALLOWED` may pass anything but a literal `False`; chunk 1
   allows only the order menu, for an admin. Chunk 4 the
   business's own dashboard and the admin screens.
2. **No writer before chunk 4.** Nothing outside `tests/` writes `is_test`:
   no attribute assignment, no `is_test=` keyword, no `"is_test"` dict key,
   no SQL `SET/INSERT … is_test` — in backend/app, backend/scripts, the
   alembic revisions (except the one that adds the column), the repo-level
   scripts, and the whole frontend (e2e seeds included: a key or an
   assignment, not a prose mention). Chunk 4 adds the
   seed script and the admin toggle to `WRITERS_ALLOWED`, and only after
   chunks 1–3 are on staging (dependency recorded on MEH-2952).
3. **Never in a response.** No Pydantic model under backend/app declares a
   field named `is_test`, so no response can carry it. (A dict key in a
   route is already caught by guard 2.) The business page learns `noindex`
   instead (chunk 3).

Each classifier has a self-test that runs the REAL function on synthetic
source, plus one case anchored to a real repo file (testing.md, MEH-1909).
"""

from __future__ import annotations

import ast
import re
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[1]
BACKEND = REPO / "backend"
REVISION = "b8cb5480552f"

# ── guard 1 · include_test allowlist ───────────────────────────────────────

#: Repo-relative paths allowed to pass include_test=<anything but False>.
#: MEH-4467 (Sapir's card, 23/12/2026): the order menu, for a signed-in admin
#: only, so a real order can be tested on a hidden business. Everyone else is
#: refused there; tests/test_meh4467_test_business_order.py holds both sides.
INCLUDE_TEST_ALLOWED: frozenset[str] = frozenset(
    {
        "backend/app/services/product_order_menu.py",
    }
)

_PREDICATES = {"is_business", "is_business_row"}


def _predicate_names(tree: ast.AST) -> set[str]:
    """The predicate names plus any local alias (`import is_business as x`)."""
    names = set(_PREDICATES)
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            for alias in node.names:
                if alias.name in _PREDICATES and alias.asname:
                    names.add(alias.asname)
    return names


def _callee(node: ast.AST) -> str | None:
    if isinstance(node, ast.Name):
        return node.id
    return getattr(node, "attr", None)


def include_test_calls(source: str) -> list[int]:
    """Line numbers of calls that may keep test rows.

    A call to is_business / is_business_row (bare, attribute, or an import
    alias) counts when it passes `include_test=` with anything other than the
    literal False, or passes `**kwargs` (which could carry it). So does
    `partial(<predicate>, include_test=...)`.
    """
    tree = ast.parse(source)
    preds = _predicate_names(tree)
    hits: list[int] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        name = _callee(node.func)
        if name == "partial" and node.args and _callee(node.args[0]) in preds:
            pass  # a partial binds the predicate's keywords: check them below
        elif name not in preds:
            continue
        for kw in node.keywords:
            if kw.arg is None:  # **kwargs
                hits.append(node.lineno)
            elif kw.arg == "include_test" and not (
                isinstance(kw.value, ast.Constant) and kw.value.value is False
            ):
                hits.append(node.lineno)
    return hits


_SKIP_DIRS = {"__pycache__", ".venv", "node_modules", ".next", "worktrees"}


def _py_files(*roots: Path):
    for root in roots:
        for path in sorted(root.rglob("*.py")):
            if _SKIP_DIRS.intersection(path.parts):
                continue
            yield path


def _rel(path: Path) -> str:
    return path.relative_to(REPO).as_posix()


class TestIncludeTestAllowlist:
    def test_classifier_self_test(self):
        assert include_test_calls("is_business()") == []
        assert include_test_calls("x.filter(is_business(include_test=False))") == []
        assert include_test_calls("is_business(include_test=True)") == [1]
        assert include_test_calls("pl.is_business(include_test=flag)") == [1]
        assert include_test_calls("is_business_row(p, include_test=True)") == [1]
        assert include_test_calls("is_business(**opts)") == [1]
        assert include_test_calls("other(include_test=True)") == []
        aliased = "from app.services.producer_listing import is_business as live\nlive(include_test=True)"
        assert include_test_calls(aliased) == [2]
        assert include_test_calls("partial(is_business, include_test=True)") == [1]
        assert include_test_calls("partial(is_business)") == []
        # anchored to a real file: producer_listing defines the predicate and
        # uses `include_test` only as a parameter, never as a True call.
        real = (BACKEND / "app/services/producer_listing.py").read_text("utf-8")
        assert "def is_business(*, include_test" in real
        assert include_test_calls(real) == []

    def test_classifier_sees_real_callers(self):
        """Control: the scan really walks the tree — it finds the callers
        that exist today (all with the default)."""
        callers = [
            _rel(p)
            for p in _py_files(BACKEND / "app")
            if re.search(r"\bis_business(_row)?\(", p.read_text("utf-8"))
        ]
        assert "backend/app/routers/producers.py" in callers
        assert len(callers) >= 15, callers

    def test_only_allowlisted_files_keep_test_rows(self):
        offenders = {}
        for path in _py_files(BACKEND / "app", BACKEND / "scripts"):
            rel = _rel(path)
            lines = include_test_calls(path.read_text("utf-8"))
            if lines:
                offenders[rel] = lines
        stale = INCLUDE_TEST_ALLOWED - offenders.keys()
        assert not stale, (
            f"INCLUDE_TEST_ALLOWED allows files that no longer need it: {stale}"
        )
        offenders = {
            f: v for f, v in offenders.items() if f not in INCLUDE_TEST_ALLOWED
        }
        assert offenders == {}, (
            "is_business(include_test=...) keeps seeded test rows on a public "
            f"surface. Allowed only in {sorted(INCLUDE_TEST_ALLOWED)} "
            f"(MEH-2952). Offenders: {offenders}"
        )


# ── guard 1b · hand-written "approved" checks are an inventory ──────────────

#: Every file that checks a producer's `status == "approved"` by hand instead
#: of through is_business() / is_business_row() / is_live_owner_row(), with
#: how many such checks it holds and why a test row is safe there. A NEW
#: hand-written check (or a new file) goes red: use the rule, or add the
#: site here with its reason. Counted 11/11/2026.
INLINE_APPROVED_CHECKS: dict[str, tuple[int, str]] = {
    "backend/app/services/producer_listing.py": (3, "the rule itself"),
    "backend/app/services/producer_approval.py": (
        1,
        "not public: a save on a live page keeps a way to receive the goods, a test page too (MEH-4467)",
    ),
    "backend/app/routers/events.py": (
        1,
        "the feed; adds not_test_producer()",
    ),
    "backend/app/services/offer_supply.py": (
        1,
        "the events customers see (moved from routers/events.py); adds "
        "not_test_producer()",
    ),
    "backend/app/routers/organizers.py": (1, "adds not_test_producer()"),
    "backend/app/routers/producer_claim.py": (
        4,
        "MEH-3945: whether a /c/ link may hand over a consent-published page, "
        "and which mail the claim sends; MEH-3947: the preview's is_live line "
        "and the admin's new-link notice; not a public read",
    ),
    "backend/app/routers/producer_name_requests.py": (
        2,
        "MEH-4467: whether the mail to the owner about the new name links the "
        "page; MEH-1872: a page not approved yet waits for the admin with its "
        "new name; neither is a public read",
    ),
    "backend/app/routers/producer_owner_invite.py": (
        1,
        "MEH-3947: the owner-invite preview's is_live line, shown only to the "
        "holder of the invite token; not a public read",
    ),
    "backend/app/routers/saved_items.py": (1, "saved events; adds not_test_producer()"),
    "backend/app/services/mcp_owner_profile.py": (
        1,
        "MEH-2109: whether the owner's own MCP preview says her live page may "
        "be checked before the new text shows; not a public read",
    ),
    "backend/app/routers/producer_posts.py": (
        1,
        "MEH-4569: whether the owner's new post alerts followers; fire_alerts "
        "re-checks is_business(), so a test row sends nothing; not a public read",
    ),
    "backend/app/services/producer_posts.py": (
        1,
        "MEH-4467: whether an update that waited for its hour alerts followers; "
        "fire_alerts re-checks is_business(), so a test row sends nothing; not "
        "a public read",
    ),
    "backend/app/services/approval_queue.py": (
        2,
        "MEH-2359: the admin's own list of what waits for a decision; a test "
        "business waits there like any other, so its state is asked, not "
        "is_test; behind require_admin, not a public read",
    ),
    "backend/app/routers/producer_video.py": (
        1,
        "MEH-339: whether a saved video goes up at once and gets a line in the "
        "admin's morning email; adds not is_test; the owner's own write, not a "
        "public read",
    ),
    "backend/app/services/mcp_owner_page_content.py": (
        1,
        "MEH-2109: whether the owner's own MCP preview says her update may "
        "alert followers; not a public read",
    ),
    "backend/app/services/rescue_writes.py": (
        1,
        "the owner's publish gate (moved from routers/rescue.py, MEH-3554)",
    ),
    "backend/app/services/rescue_schedule.py": (
        1,
        "can_host: the same owner publish gate, run by the weekly job (MEH-3703); "
        "the public list still adds not_test_producer()",
    ),
    "backend/app/services/rescue_reads.py": (
        1,
        "public list adds not_test_producer() (moved from routers/rescue.py, MEH-3541)",
    ),
    "backend/app/services/social_post_queue.py": (
        1,
        "MEH-3327: skip_reason, whether a brand post may be queued; it also "
        "skips a test business or one whose owner is a test account; not a "
        "public read",
    ),
    "backend/app/services/social_publisher.py": (
        1,
        "MEH-3327: never publish a brand post for a business that left the "
        "site after the approval (a test business is never queued); not a "
        "public read",
    ),
    "backend/app/routers/admin.py": (1, "admin screens and state transitions"),
    "backend/app/services/admin_producer_reads.py": (
        1,
        "licence-expiry list (moved from routers/admin.py, MEH-3562)",
    ),
    "backend/app/routers/admin_decisions.py": (
        2,
        "admin screens and state transitions; a second approval mails nobody (MEH-4467)",
    ),
    "backend/app/routers/admin_kashrut.py": (
        1,
        "admin screens (set-ambassador deleted, MEH-3527)",
    ),
    "backend/app/services/admin_user_writes.py": (
        1,
        "blocking the only owner hides a live business — a state transition, "
        "test row or not (MEH-2871; moved from routers/admin_extra.py, MEH-3537)",
    ),
    "backend/app/services/producer_owner_update.py": (
        1,
        "the owner's own dashboard (moved from routers/producer_me.py, MEH-3841)",
    ),
    "backend/app/routers/producer_me_review.py": (1, "the owner's own dashboard"),
    "backend/app/routers/admin_review_link.py": (
        1,
        "admin mints an approved business's review link (MEH-4026); not a public read",
    ),
    "backend/app/routers/producer_me.py": (
        1,
        "the owner's own dashboard: the business-community invite row "
        "(_community_invite_url), shown to the owner only, test row or not",
    ),
    "backend/app/services/group_buy_writes.py": (1, "the owner opening a group buy"),
    "backend/app/services/product_order_outbox.py": (
        1,
        "the review email (MEH-3624): a test business still runs it, as a "
        "test send, so the status gate must not hide is_test rows",
    ),
    "backend/app/services/leads_sync.py": (
        2,
        "MEH-4310: the token-gated leads-sheet snapshot (not a public read; "
        "its query already filters is_test): whether a claim link can still "
        "work, and whether the page has a live URL",
    ),
    "backend/app/services/kashrut_cert_proxy.py": (
        1,
        "kashrut certs: a resource of the page itself, reopened in chunk 3 "
        "(moved from routers/producers.py, MEH-3559)",
    ),
    "backend/app/routers/reports.py": (
        1,
        "MEH-1266: a guest reports the business from its own page (a write that "
        "shows nothing), like POST review",
    ),
    "backend/app/routers/reviews.py": (
        1,
        "POST review: a resource of the page itself, chunk 3",
    ),
    "backend/app/services/approved_edit_moderation.py": (
        1,
        "the owner's own save: _is_checked, the one rule for whose text the AI"
        " reads, a live or a paused page (MEH-4900; five copies before it)",
    ),
    "backend/app/services/onboarding_followup.py": (
        1,
        "owner emails: the send layer, chunk 2",
    ),
}

#: Names a producer row goes by at these sites. A check on another name
#: (`owner.status`, raw SQL, `filter_by(status=...)`) is NOT counted — this
#: inventory covers the ORM `<producer>.status ==/!= "approved"` form only,
#: and says so (raw SQL lives in chat_db_tools, out of scope until its GRANT).
_PRODUCER_NAMES = {"Producer", "producer", "p", "owner_producer", "biz", "business"}


def _is_producer_status(node: ast.AST) -> bool:
    return (
        isinstance(node, ast.Attribute)
        and node.attr == "status"
        and isinstance(node.value, ast.Name)
        and node.value.id in _PRODUCER_NAMES
    )


def _is_approved(node: ast.AST) -> bool:
    return isinstance(node, ast.Constant) and node.value == "approved"


def inline_approved_checks(source: str) -> int:
    """Hand-written producer-approved checks: `x.status ==/!= "approved"` in
    either order (multi-line included), `x.status.in_([... "approved" ...])`, or
    `x.status in / not in (... "approved" ...)`.
    Parsed, so comments and docstrings never count."""
    n = 0
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Compare) and len(node.ops) == 1:
            left, right = node.left, node.comparators[0]
            if isinstance(node.ops[0], (ast.Eq, ast.NotEq)) and (
                (_is_producer_status(left) and _is_approved(right))
                or (_is_producer_status(right) and _is_approved(left))
            ):
                n += 1
            elif (
                isinstance(node.ops[0], (ast.In, ast.NotIn))
                and _is_producer_status(left)
                and isinstance(right, (ast.List, ast.Tuple, ast.Set))
                and any(_is_approved(e) for e in right.elts)
            ):
                n += 1
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr == "in_"
            and _is_producer_status(node.func.value)
            and node.args
            and isinstance(node.args[0], (ast.List, ast.Tuple, ast.Set))
            and any(_is_approved(e) for e in node.args[0].elts)
        ):
            n += 1
    return n


class TestInlineApprovedChecks:
    def test_classifier_self_test(self):
        assert inline_approved_checks('q.filter(Producer.status == "approved")') == 1
        assert (
            inline_approved_checks("if producer.status != 'approved':\n    pass") == 1
        )
        assert inline_approved_checks('# producer.status == "approved"') == 0
        assert (
            inline_approved_checks('"""`producer.status == "approved"` in prose"""')
            == 0
        )
        assert inline_approved_checks('ex.status == "approved"') == 0
        assert inline_approved_checks('x = "approved" == producer.status') == 1
        assert (
            inline_approved_checks(
                'q.filter(\n    Producer.status\n    == "approved"\n)'
            )
            == 1
        )
        assert (
            inline_approved_checks('Producer.status.in_(["approved", "pending"])') == 1
        )
        assert inline_approved_checks('producer.status in ("approved", "x")') == 1
        assert inline_approved_checks('p.status not in {"approved"}') == 1
        assert inline_approved_checks('producer.status in ("pending",)') == 0
        real = (BACKEND / "app/routers/organizers.py").read_text("utf-8")
        assert inline_approved_checks(real) == 1

    def test_inventory_matches_the_code(self):
        found = {}
        for path in _py_files(BACKEND / "app"):
            n = inline_approved_checks(path.read_text("utf-8"))
            if n:
                found[_rel(path)] = n
        expected = {k: v[0] for k, v in INLINE_APPROVED_CHECKS.items()}
        assert found == expected, (
            "A hand-written producer `status == 'approved'` check appeared or "
            "moved. A public reader must go through is_business() / "
            "not_test_producer() / is_live_owner_row() so a seeded test row "
            "stays hidden (MEH-2952); a non-public one is added to "
            f"INLINE_APPROVED_CHECKS with its reason. found={found}"
        )


# ── guard 2 · no writer before chunk 4 ─────────────────────────────────────

#: Repo-relative paths allowed to write is_test. Chunk 4 (MEH-2952): the
#: admin toggle «עסק בדיקה, מוסתר מהאתר» and the seed script's opt-in flag
#: (off by default — the staging demo businesses stay visible, MEH-2794).
#: Nothing else; a new writer is a decision, not an allowlist line.
WRITERS_ALLOWED: frozenset[str] = frozenset(
    {
        "backend/app/routers/admin_test_business.py",
        "backend/scripts/seed_demo_business.py",
        # The hidden business of the order walk on staging (Sapir 30/12/2026).
        "backend/scripts/seed_order_journey_demo.py",
    }
)

#: Where the column is DECLARED, which is not a write.
#: User moved to users.py with its `is_test` column (MEH-4467).
_DECLARATIONS = {"backend/app/models/models.py", "backend/app/models/users.py"}

#: `is_test` as an assignment target in a SET clause (before any WHERE), or
#: as a column of an INSERT. A read (`WHERE NOT is_test`, a SELECT) is not.
_SQL_WRITE = re.compile(
    r"\bSET\b(?:(?!\bWHERE\b)[^;])*?\bis_test\s*=(?!=)"
    r"|\bINSERT\s+INTO\s+[\w.\"]+\s*\([^)]*\bis_test\b",
    re.IGNORECASE | re.DOTALL,
)


def sql_write_lines(text: str) -> list[int]:
    """Real line numbers of SQL that writes is_test."""
    return sorted(
        {text.count("\n", 0, m.start()) + 1 for m in _SQL_WRITE.finditer(text)}
    )


def is_test_writes(source: str, *, declares_column: bool = False) -> list[int]:
    """Line numbers that write `is_test` in Python source."""
    hits: list[int] = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.ClassDef) and not declares_column:
            # a class-level `is_test = Column(...)` declares a column
            for stmt in node.body:
                if isinstance(stmt, (ast.Assign, ast.AnnAssign)):
                    targets = (
                        stmt.targets if isinstance(stmt, ast.Assign) else [stmt.target]
                    )
                    if any(
                        isinstance(t, ast.Name) and t.id == "is_test" for t in targets
                    ):
                        hits.append(stmt.lineno)
        if isinstance(node, (ast.Assign, ast.AugAssign, ast.AnnAssign)):
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            flat: list[ast.AST] = []
            while targets:
                t = targets.pop()
                if isinstance(t, (ast.Tuple, ast.List)):
                    targets.extend(t.elts)
                else:
                    flat.append(t)
            for t in flat:
                if (isinstance(t, ast.Attribute) and t.attr == "is_test") or (
                    isinstance(t, ast.Subscript)
                    and isinstance(t.slice, ast.Constant)
                    and t.slice.value == "is_test"
                ):
                    hits.append(node.lineno)
        elif isinstance(node, ast.Call):
            for kw in node.keywords:
                if kw.arg == "is_test":
                    hits.append(node.lineno)
            # setattr(obj, "is_test", ...)
            if (
                isinstance(node.func, ast.Name)
                and node.func.id == "setattr"
                and len(node.args) >= 2
                and isinstance(node.args[1], ast.Constant)
                and node.args[1].value == "is_test"
            ):
                hits.append(node.lineno)
        elif isinstance(node, ast.Dict):
            for key in node.keys:
                if (isinstance(key, ast.Constant) and key.value == "is_test") or (
                    isinstance(key, ast.Attribute) and key.attr == "is_test"
                ):
                    hits.append(node.lineno)
        elif isinstance(node, ast.Constant) and isinstance(node.value, str):
            if sql_write_lines(node.value):
                hits.append(node.lineno)
    return sorted(set(hits))


_FRONTEND_EXT = {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".json"}
_FRONTEND_SKIP = {
    "node_modules",
    ".next",
    "coverage",
    "playwright-report",
    "test-results",
}


#: A key or an assignment: `is_test: true`, `is_test = x`, `{"is_test": …}`,
#: `["is_test"]`. A prose mention in a comment (`is_test` in backticks) is
#: not one.
_FRONTEND_WRITE = re.compile(r"""\bis_test\s*[:=](?!=)|["']is_test["']""")


def frontend_writes(text: str) -> list[int]:
    """Lines where frontend code (e2e seeds included) sends or sets is_test."""
    return [
        i for i, line in enumerate(text.splitlines(), 1) if _FRONTEND_WRITE.search(line)
    ]


class TestNoWriterBeforeChunk4:
    def test_classifier_self_test(self):
        assert is_test_writes("p.is_test = True") == [1]
        assert is_test_writes("Producer(name='x', is_test=True)") == [1]
        assert is_test_writes("q.update({'is_test': True})") == [1]
        assert is_test_writes("setattr(p, 'is_test', True)") == [1]
        assert is_test_writes("text('UPDATE producers SET is_test = true')") == [1]
        assert is_test_writes("x = 1\np.is_test |= flag") == [2]
        assert is_test_writes("q.update({Producer.is_test: True})") == [1]
        assert is_test_writes("update(P).values({P.__table__.c.is_test: True})") == [1]
        # a read into a local is not a write
        assert is_test_writes("is_test = producer.is_test") == []
        # reads are not writes
        assert is_test_writes("q.filter(Producer.is_test.is_(False))") == []
        assert is_test_writes("if producer.is_test: pass") == []
        assert is_test_writes("text('SELECT 1 WHERE p.is_test IS FALSE')") == []
        assert (
            is_test_writes(
                "text(\"UPDATE producers SET status='inactive' WHERE NOT is_test\")"
            )
            == []
        )
        assert is_test_writes(
            "text('INSERT INTO producers (name, is_test) VALUES (1, true)')"
        ) == [1]
        assert is_test_writes('"""We never update is_test here."""') == []
        assert (
            sql_write_lines("set -euo pipefail\npsql -c 'SELECT 1 WHERE is_test';\nx")
            == []
        )
        assert sql_write_lines("a;\n\nUPDATE producers\n  SET is_test = true;") == [4]
        assert is_test_writes("p.name, p.is_test = 'x', True") == [1]
        assert is_test_writes("data['is_test'] = True") == [1]
        # the class-level column declaration is allowed only where declared
        decl = "class P:\n    is_test = Column(Boolean)"
        assert is_test_writes(decl, declares_column=True) == []
        assert is_test_writes(decl) == [2]
        assert frontend_writes("api.post('/x', { is_test: true })") == [1]
        assert frontend_writes('body = {"is_test": true}') == [1]
        assert frontend_writes("p.is_test = true") == [1]
        assert frontend_writes("if (p.is_test === true) {}") == []
        # anchored to a real file: the golden-path session names the column
        # in a comment only — prose, not a write.
        session = (REPO / "frontend/e2e/golden/session.ts").read_text("utf-8")
        assert "before `is_test`" in session
        assert frontend_writes(session) == []
        # anchored to real files: the model declares, the listing reads
        models = (BACKEND / "app/models/models.py").read_text("utf-8")
        assert "is_test: Mapped[bool] = mapped_column(" in models
        assert is_test_writes(models, declares_column=True) == []
        assert is_test_writes(models) != []  # the declaration IS seen
        listing = (BACKEND / "app/services/producer_listing.py").read_text("utf-8")
        assert "Producer.is_test.is_(False)" in listing
        assert is_test_writes(listing) == []

    def test_no_python_writer_outside_tests(self):
        roots = [
            BACKEND / "app",
            BACKEND / "scripts",
            BACKEND / "alembic",
            REPO / "scripts",
            REPO / ".github",  # the post-release smoke lives in .github/scripts
            REPO / ".claude",
            REPO / "frontend",  # e2e helpers written in Python
        ]
        offenders = {}
        scanned = 0
        for path in _py_files(*[r for r in roots if r.exists()]):
            rel = _rel(path)
            if REVISION in path.name or rel in WRITERS_ALLOWED:
                continue
            scanned += 1
            lines = is_test_writes(
                path.read_text("utf-8"), declares_column=rel in _DECLARATIONS
            )
            if lines:
                offenders[rel] = lines
        assert scanned > 100, scanned  # control: the walk found the tree
        stale = [
            rel
            for rel in WRITERS_ALLOWED
            if not is_test_writes((REPO / rel).read_text("utf-8"))
        ]
        assert not stale, (
            f"WRITERS_ALLOWED allows files that no longer write it: {stale}"
        )
        assert offenders == {}, (
            "is_test is written outside tests before chunk 4 (MEH-2952: writers "
            f"are the seed script and the admin toggle, chunk 4). {offenders}"
        )

    def test_no_sql_or_shell_writer(self):
        """Seeds also come as .sql / .sh (backend/scripts/*.sql exists)."""
        offenders = {}
        scanned = 0
        for root in (BACKEND, REPO / "scripts", REPO / ".github"):
            for path in sorted(root.rglob("*")):
                if path.suffix not in {".sql", ".sh"} or ".venv" in path.parts:
                    continue
                scanned += 1
                lines = sql_write_lines(path.read_text("utf-8", errors="ignore"))
                if lines:
                    offenders[_rel(path)] = lines
        assert scanned > 5, scanned
        assert offenders == {}, offenders

    def test_no_frontend_writer(self):
        root = REPO / "frontend"
        offenders = {}
        scanned = 0
        for path in sorted(root.rglob("*")):
            if (
                not path.is_file()
                or path.suffix not in _FRONTEND_EXT
                or _FRONTEND_SKIP.intersection(path.parts)
            ):
                continue
            scanned += 1
            lines = frontend_writes(path.read_text("utf-8", errors="ignore"))
            if lines:
                offenders[_rel(path)] = lines
        assert scanned > 100, scanned
        assert offenders == {}, (
            "The frontend (e2e seeds included) never sends or sets is_test "
            f"before chunk 4 (MEH-2952). {offenders}"
        )


# ── guard 3 · never in a response ──────────────────────────────────────────


_ALIAS_KWS = {"alias", "serialization_alias", "validation_alias"}


def _is_orm_column(annotation: ast.expr) -> bool:
    """`is_test: Mapped[bool]` declares the database column (models), never a
    field a response sends: a schema is not annotated Mapped (MEH-4467)."""
    return (
        isinstance(annotation, ast.Subscript)
        and isinstance(annotation.value, ast.Name)
        and annotation.value.id == "Mapped"
    )


def schema_fields_named_is_test(source: str) -> list[int]:
    """Ways a model could serialize a key named is_test: an annotated field,
    a method (`@computed_field def is_test`), or a Field/alias keyword whose
    value is "is_test"."""
    hits = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.ClassDef):
            for stmt in node.body:
                if (
                    isinstance(stmt, ast.AnnAssign)
                    and isinstance(stmt.target, ast.Name)
                    and stmt.target.id == "is_test"
                    and not _is_orm_column(stmt.annotation)
                ) or (
                    isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef))
                    and stmt.name == "is_test"
                ):
                    hits.append(stmt.lineno)
        elif isinstance(node, ast.Call):
            for kw in node.keywords:
                if (
                    kw.arg in _ALIAS_KWS
                    and isinstance(kw.value, ast.Constant)
                    and kw.value.value == "is_test"
                ):
                    hits.append(node.lineno)
    return sorted(set(hits))


class TestNeverInAResponse:
    def test_classifier_self_test(self):
        assert schema_fields_named_is_test(
            "class A(BaseModel):\n    is_test: bool"
        ) == [2]
        assert (
            schema_fields_named_is_test("class A(BaseModel):\n    noindex: bool") == []
        )
        computed = "class A(BaseModel):\n    @computed_field\n    def is_test(self) -> bool:\n        return True"
        assert schema_fields_named_is_test(computed) == [3]
        aliased = (
            "class A(BaseModel):\n    x: bool = Field(serialization_alias='is_test')"
        )
        assert schema_fields_named_is_test(aliased) == [2]
        # the ORM column is not a response field; a schema field still is
        orm = "class P(Base):\n    is_test: Mapped[bool] = mapped_column(Boolean)"
        assert schema_fields_named_is_test(orm) == []
        assert schema_fields_named_is_test(
            "class A(BaseModel):\n    is_test: bool = False"
        ) == [2]
        real = (BACKEND / "app/schemas/producer_out.py").read_text("utf-8")
        assert "class ProducerDetailOut(" in real
        assert schema_fields_named_is_test(real) == []

    def test_no_schema_declares_is_test(self):
        offenders = {}
        for path in _py_files(BACKEND / "app"):
            lines = schema_fields_named_is_test(path.read_text("utf-8"))
            if lines:
                offenders[_rel(path)] = lines
        assert offenders == {}, offenders

    @pytest.mark.parametrize(
        "schema",
        [
            "ProducerListOut",
            "ProducerDetailOut",
            "ProducerAdminOut",
            "ProducerOwnerOut",
            "UserOut",
        ],
    )
    def test_serialized_models_carry_no_is_test(self, schema):
        """Behaviour, not text: the model's own field set (incl. inherited)."""
        from app.schemas import schemas

        model = getattr(schemas, schema, None)
        assert model is not None, f"{schema} renamed? update this list"
        assert "is_test" not in model.model_fields
