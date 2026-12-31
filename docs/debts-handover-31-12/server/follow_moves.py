"""
Module:   follow_moves
Purpose:  Every list that names a moved function by its file (test inventories, guard lists,
          feature docs) names the new file. Each row keeps its count, its reason and its rule.
Run:      from the repo root, after move_to_services.py, before the commit. HEAD is the state before.
Does NOT: add a row, raise a number or change a check. An edit that does not match stops it.
"""
import ast
import json
import os
import pathlib
import re
import subprocess
import sys

APP = pathlib.Path("backend/app")


def defs(src):
    out = set()
    for n in ast.parse(src).body:
        if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            out.add(n.name)
        elif isinstance(n, ast.Assign):
            out |= {t.id for t in n.targets if isinstance(t, ast.Name)}
        elif isinstance(n, ast.AnnAssign) and isinstance(n.target, ast.Name):
            out.add(n.target.id)
    return out


def before(p):
    return subprocess.run(["git", "show", f"HEAD:{p}"], capture_output=True, text=True).stdout


new = {}
for p in (APP / "services").glob("*.py"):
    for n in defs(p.read_text("utf-8")) - defs(before(p)):
        new.setdefault(n, []).append(p.name)
moved = {}  # ("routers/x.py", name) -> "services/y.py"
for p in (APP / "routers").glob("*.py"):
    text = p.read_text("utf-8")
    for n in defs(before(p)) - defs(text):
        homes = [h for h in new.get(n, []) if f"app.services.{h[:-3]} " in text + " " or len(new[n]) == 1]
        if len(homes) == 1:
            moved[f"routers/{p.name}", n] = f"services/{homes[0]}"

count = 0
problems = []


def edit(path, fn):
    global count
    p = pathlib.Path(path)
    old = p.read_text("utf-8")
    s = fn(old)
    if s != old:
        p.write_text(s, "utf-8")
        count += 1


def once(path, *pairs):
    def fn(s):
        for a, b in pairs:
            if s.count(a) != 1:
                problems.append(f"{path}: {s.count(a)} matches for {a[:70]!r}")
                continue
            s = s.replace(a, b)
        return s

    edit(path, fn)


# 1. Inventories keyed by (file, function).
edit(
    "tests/_test_meh2952_send_layer__common.py",
    lambda s: re.sub(
        r'"(routers/\w+\.py)"(,\s*)"(\w+)"',
        lambda m: f'"{moved.get((m[1], m[3]), m[1])}"{m[2]}"{m[3]}"',
        s,
    ),
)
edit(
    "tests/test_seller_number_readers.py",
    lambda s: re.sub(r'"(routers/\w+\.py):(\w+)"', lambda m: f'"{moved.get((m[1], m[2]), m[1])}:{m[2]}"', s),
)

# 2. Inventories keyed by file alone: the row goes with the one line it counts.
once(
    "tests/test_meh2952_is_test_guards.py",
    ('"backend/app/routers/saved_items.py": (', '"backend/app/services/visible_items.py": ('),
    ('"backend/app/routers/producer_posts.py": (', '"backend/app/services/producer_post_writes.py": ('),
    ('"backend/app/routers/reviews.py": (', '"backend/app/services/review_writes.py": ('),
)
once(
    "tests/test_business_lookup_owner.py",
    (
        '    "routers/producer_claim.py": 3,\n',
        '    "routers/producer_claim.py": 2,\n    "services/admin_draft_products.py": 1,  # moved from producer_claim.py\n',
    ),
)
once(
    "tests/test_meh4242_one_review.py",
    ("# written through routers/reviews.py `_save_review`", "# written through services/review_writes.py `_save_review`"),
    ("the one review of a business (routers/reviews.py)", "the one review of a business (services/review_writes.py)"),
    ('"through routers/reviews.py `_save_review`, or', '"through services/review_writes.py `_save_review`, or'),
    ('writers == ["routers/reviews.py"]', 'writers == ["services/review_writes.py"]'),
)
once(
    "tests/test_ai_daily_caps.py",
    ('"app.routers.reviews": "moderation of', '"app.services.review_writes": "moderation of'),
    ('"app.routers.reviews": "moderation on', '"app.services.review_writes": "moderation on'),
)
once("tests/test_anthropic_http_client.py", ('("app.routers.reviews", "_get_ai_client"', '("app.services.review_writes", "_get_ai_client"'))

# 3. Guard lists. The sentence is excused where it now stands, and its new file is read too.
once(
    "scripts/checks/owner-word.json",
    ('"backend/app/routers/producer_claim.py: אפשר', '"backend/app/services/admin_draft_products.py: אפשר'),
    (
        '    "backend/app/services/admin_producer_emails.py",\n',
        '    "backend/app/services/admin_draft_products.py",\n    "backend/app/services/admin_producer_emails.py",\n',
    ),
)
base = pathlib.Path("scripts/checks/backend-error-copy-baseline.txt")
total = lambda: sum(int(x.split()[0]) for x in base.read_text("utf-8").splitlines() if x[:1] != "#")  # noqa: E731
was = total()
subprocess.run([sys.executable, "scripts/checks/lib/backend_error_copy.py", "--write-baseline"], check=True)
if total() > was:
    sys.exit(f"error copy went up: {was} -> {total()}")

# 4. Feature docs that say `function` and its file on one line.
PATH = re.compile(r"backend/app/(routers/\w+\.py)")


def docs(s):
    out = []
    for line in s.splitlines(keepends=True):
        for m in reversed(list(PATH.finditer(line))):
            near = line[max(0, m.start() - 110) : m.end() + 40]
            homes = {moved[m[1], n] for n in re.findall(r"`(\w+)`", near) if (m[1], n) in moved}
            if len(homes) == 1:
                line = line[: m.start(1)] + homes.pop() + line[m.end(1) :]
        out.append(line)
    return "".join(out)


for f in pathlib.Path("docs/features").glob("*.md"):
    edit(f, docs)

# 5. Scripts and tests that reach a moved name in a shape the mover does not read.
for f in ("tests/test_meh2350_moderation_prompt_injection.py", "tests/test_meh2351_structured_outputs.py"):
    once(f, ('"app.routers.reviews",\n', '"app.services.review_writes",\n'))
once(
    "tests/test_meh2871_state_combinations.py",
    (
        'registrations_router,\n            "visible_experiences_query"',
        'event_signups,\n            "visible_experiences_query"',
    ),
    ("from app.routers import registrations as registrations_router\n", "from app.services import event_signups\n"),
)
once("scripts/oneoff/eval_meh2335_moderation.py", ("from app.routers import reviews  # noqa", "from app.services import review_writes as reviews  # noqa"))
once("scripts/shared_constants.py", ("alerts._TYPE_CAP_WINDOWS", "favorite_alerts._TYPE_CAP_WINDOWS"), ("    from app.routers import (\n        alerts,\n", "    from app.services import favorite_alerts\n    from app.routers import (\n"))
once(
    ".claude/rules/notifications.md",
    ('  - "backend/app/routers/alerts.py"\n', '  - "backend/app/routers/alerts.py"\n  - "backend/app/services/favorite_alerts.py"\n'),
)
# The action map marks a route that sends mail: it also looks in the service the route calls.
once(
    "scripts/release/_action_map_p01.py",
    (
        '''@functools.lru_cache(maxsize=None)
def notifying_functions(module: str) -> frozenset[str]:
    """Top-level functions of backend/app/routers/<module>.py that send a
    notification, directly or via same-module helpers. Stdlib only."""
    path = ROUTERS_DIR / f"{module}.py"
    if not path.is_file():
''',
        '''def notifying_functions(module: str) -> frozenset[str]:
    """Top-level functions of backend/app/routers/<module>.py that send a
    notification: directly, via same-module helpers, or in the service
    function they call (MEH-4467). Stdlib only."""
    return _notifying(ROUTERS_DIR / f"{module}.py", True)


@functools.lru_cache(maxsize=None)
def _notifying(path: Path, follow: bool) -> frozenset[str]:
    if not path.is_file():
''',
    ),
    (
        '''                    if NOTIFY_MODULE_RE.match(f"app.services.{a.name}")
                }
''',
        '''                    if NOTIFY_MODULE_RE.match(f"app.services.{a.name}")
                }
            elif follow and node.module.startswith("app.services."):
                home = ROUTERS_DIR.parent.joinpath(*node.module.split(".")[1:])
                sends = _notifying(home.with_suffix(".py"), False)
                senders |= {a.asname or a.name for a in node.names if a.name in sends}
''',
    ),
)

# Its entry file binds every name of its parts (tests/test_meh3542_split_scripts_reexport.py).
once("scripts/release/action_map.py", ("    _nodes,\n", "    _nodes,\n    _notifying,\n"))
# The single cancel moved, the cancel of a whole routine stayed, and both call these two. A test
# that already patches the moved cancel patches all of it there.
silenced = pathlib.Path("tests/test_silenced_errors.py")
if silenced.exists():
    edit(
        silenced,
        lambda s: "\n\n\n".join(
            re.sub(r"app\.routers\.rescue\.(queue_business_cancel_emails|paid_open_order_ids)", r"app.services.rescue_offer_writes.\1", f)
            if "app.services.rescue_offer_writes." in f
            else f
            for f in s.split("\n\n\n")
        ),
    )

if problems:
    sys.exit("\n".join(problems))

# 6. Comments that say where a moved function lives.
SAID = {(r.split("/")[1][:-3], n): h.split("/")[1][:-3] for (r, n), h in moved.items()}
MODS = "|".join(sorted({m for m, _ in SAID}, key=len, reverse=True))


def said(s):
    def sub(m):
        home = SAID.get((m[2], m[3]))
        return f"{'services/' if m[1] else ''}{home}.{m[3]}" if home else m[0]

    return re.sub(rf"(?<![\w.])(routers/)?({MODS})\.(\w+)", sub, s)


for root in ("backend/app", "tests"):
    for f in pathlib.Path(root).rglob("*.py"):
        edit(f, said)

# 7. The generated map of messages.
env = {**os.environ, "UPDATE_NOTIFICATIONS_MAP": "1"}
subprocess.run([sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider", "tests/test_meh3594_notifications_map.py"], env=env, stdout=subprocess.DEVNULL)
if subprocess.run(["git", "diff", "--quiet", "--", "docs/NOTIFICATIONS.md"]).returncode == 0:
    sys.exit("docs/NOTIFICATIONS.md was not written: is the test database up?")
print(json.dumps({"names moved": len(moved), "files changed": count, "error copy": [was, total()]}))
