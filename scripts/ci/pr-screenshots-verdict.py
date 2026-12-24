#!/usr/bin/env python3
"""pr-screenshots-verdict.py — the `PR screenshots` status for the PR head.

Purpose:  A capture is evidence only when it is checked (review on #6820,
          19/12/2026). This reads what scripts/ci/pr-screenshots.mjs wrote and
          decides whether the rule 23/38 evidence exists: for every page, a
          phone shot in WebKit at 390 wide and a desktop shot in Chromium at
          1280 wide, each a non-empty file of a 2xx response that ended on the
          asked route (a 404, a login redirect or a failed load does not
          count), no dynamic page left without a real URL, and no two shots in
          one file. .github/workflows/pr-screenshots.yml posts the verdict as
          the commit status `PR screenshots` (a queue condition since MEH-3816 follow-up).
Input:    argv[1] = the capture folder. A folder with no pages.txt means the
          diff had no UI file (the capture script exits without writing).
Output:   one line, `success|<description>` or `failure|<description>`.
          Exit 0 either way: the status carries the verdict.
Self-test: --self-test
"""
import json
import os
import sys

PHONE = ("webkit", 390)
DESKTOP = ("chromium", 1280)


def verdict(folder):
    pages_file = os.path.join(folder, "pages.txt")
    if not os.path.exists(pages_file):
        return "success", "no UI file in the diff, no screenshots needed"
    unresolved_file = os.path.join(folder, "unresolved.txt")
    if os.path.exists(unresolved_file):
        unresolved = [u.strip() for u in open(unresolved_file, encoding="utf-8") if u.strip()]
        if unresolved:
            return "failure", (
                "dynamic page needs a real URL on a 'Screenshot pages:' line: " + ", ".join(unresolved)
            )[:140]
    pages = [p.strip() for p in open(pages_file, encoding="utf-8") if p.strip()]
    if not pages:
        return "failure", "the capture listed no pages"
    try:
        shots = json.load(open(os.path.join(folder, "manifest.json"), encoding="utf-8"))
    except (OSError, ValueError) as e:
        return "failure", f"no readable manifest ({type(e).__name__})"
    files = [s.get("file") for s in shots if s.get("file")]
    if len(files) != len(set(files)):
        return "failure", "two shots share one file name"
    missing = []
    for page in pages:
        for browser, width in (PHONE, DESKTOP):
            ok = False
            why = "no shot"
            for s in shots:
                # A state shot is not the page: its answer or width may be the PR's own.
                if s.get("state") or s.get("route") != page or s.get("browser") != browser:
                    continue
                if (s.get("viewport") or {}).get("width") != width:
                    why = "wrong width"
                    continue
                status = s.get("status")
                if not isinstance(status, int) or not 200 <= status < 300:
                    why = f"HTTP {status}"
                    continue
                if s.get("final_route") != page:
                    why = f"ended on {s.get('final_route')}"
                    continue
                f = os.path.join(folder, s.get("file") or "\0")
                if not os.path.exists(f) or os.path.getsize(f) == 0:
                    why = "no file"
                    continue
                ok = True
                break
            if not ok:
                missing.append(f"{page} {browser} {width} ({why})")
    if missing:
        return "failure", "not proven: " + ", ".join(missing)[:120]
    return "success", f"{len(pages)} pages: WebKit 390 + Chromium 1280"


def self_test():
    import tempfile

    def case(name, expect, pages, shots, files, unresolved=None):
        d = tempfile.mkdtemp()
        if unresolved is not None:
            open(os.path.join(d, "unresolved.txt"), "w").write("".join(u + "\n" for u in unresolved))
        if pages is not None:
            open(os.path.join(d, "pages.txt"), "w").write("\n".join(pages) + "\n")
        if shots is not None:
            json.dump(shots, open(os.path.join(d, "manifest.json"), "w"))
        for f, size in files.items():
            open(os.path.join(d, f), "wb").write(b"x" * size)
        got = verdict(d)[0]
        print(f"  [{'ok' if got == expect else 'XX'}] {name} -> {got}")
        return got == expect

    ok = {"status": 200, "final_route": "/"}
    good = [
        dict(ok, route="/", browser="webkit", viewport={"width": 390, "height": 844}, file="a.jpg"),
        dict(ok, route="/", browser="chromium", viewport={"width": 1280, "height": 800}, file="b.jpg"),
    ]
    not_found = [dict(good[0], status=404), good[1]]
    redirected = [dict(good[0], final_route="/login"), good[1]]
    failed_load = [dict(good[0], status=None, final_route=None, file=None), good[1]]
    fallback = [dict(good[0], browser="chromium"), good[1]]
    results = [
        case("no UI diff", "success", None, None, {}),
        case("both shots present", "success", ["/"], good, {"a.jpg": 5, "b.jpg": 5}),
        case("chromium fallback is not webkit", "failure", ["/"], fallback, {"a.jpg": 5, "b.jpg": 5}),
        case("empty file", "failure", ["/"], good, {"a.jpg": 0, "b.jpg": 5}),
        case("file missing", "failure", ["/"], good, {"b.jpg": 5}),
        case("no manifest", "failure", ["/"], None, {}),
        case("second page not shot", "failure", ["/", "/map"], good, {"a.jpg": 5, "b.jpg": 5}),
        case("404 page", "failure", ["/"], not_found, {"a.jpg": 5, "b.jpg": 5}),
        case("login redirect", "failure", ["/"], redirected, {"a.jpg": 5, "b.jpg": 5}),
        case("a state shot does not stand in for its page", "failure", ["/"],
             [dict(good[0], state="pretend /api/x with {}"), dict(good[0], final_route="/login", file="c.jpg"), good[1]],
             {"a.jpg": 5, "c.jpg": 5, "b.jpg": 5}),
        case("failed load", "failure", ["/"], failed_load, {"b.jpg": 5}),
        case("dynamic page with no URL", "failure", [], [], {}, ["/producer/[slug]"]),
        case("dynamic page beside a captured one", "failure", ["/"], good, {"a.jpg": 5, "b.jpg": 5}, ["/producer/[slug]"]),
        case("two shots share a file", "failure", ["/"], [good[0], dict(good[1], file="a.jpg")], {"a.jpg": 5}),
        case("nothing unresolved", "success", ["/"], good, {"a.jpg": 5, "b.jpg": 5}, []),
    ]
    return 0 if all(results) else 1


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        sys.exit(self_test())
    state, desc = verdict(sys.argv[1])
    print(f"{state}|{desc}")
