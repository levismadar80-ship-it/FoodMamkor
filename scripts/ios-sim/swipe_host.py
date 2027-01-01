"""
Module:   swipe_host
Purpose:  Run WebKit's own Back swipe against the site on the iOS Simulator
          and measure the gap between Safari's swipe snapshot and the live
          page (MEH-4167, the 09/12 black frame). Synthesised edge touches
          (idb, Appium W3C, XCTest drag) never started the swipe in five runs,
          so this builds swipe_host/main.swift: a WKWebView with Back swipes
          on, driven by the testing selectors WebKit's layout tests use.
Touches:  the booted simulator (install, launch, recordVideo, log stream),
          the target site (GET only), a trivial public page as a baseline.
Does NOT: run Safari itself (same ViewGestureController, not the same app);
          tap with a finger (the swipe starts at the gesture's end).
Related:  scripts/ios-sim/swipe_check.py (detector, Safari attempts),
          back_check.py (calls this first).
History:  MEH-4167 (creation, 09/12; warm-up and silent-launch cut, 11/12).
"""
import glob
import os
import re
import subprocess
import sys
import time

import flash_detect
import swipe_check

HERE = os.path.dirname(os.path.abspath(__file__))
BUNDLE = "com.mehamakor.swipehost"
ROUNDS = 4
# Seconds of simulator sessions before the rest are skipped: the job has 30
# minutes, ~3 go to setup and the Safari rounds of back_check run after this.
BUDGET_S = 14 * 60
# The release gate's job has 20 minutes (ios-safari-check.yml), ~5 of them
# setup and build; a healthy gate run needs about 10.5 minutes of sessions.
GATE_BUDGET_S = 12 * 60
# A page with no framework: if the gap shows here too, it is WebKit's own and
# not something the site does.
BASELINE = ("https://example.com/", "a")

PLIST = """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>{bundle}</string>
<key>CFBundleExecutable</key><string>SwipeHost</string>
<key>CFBundleName</key><string>SwipeHost</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleSupportedPlatforms</key><array><string>iPhoneSimulator</string></array>
<key>LSRequiresIPhoneOS</key><true/>
<key>MinimumOSVersion</key><string>17.0</string>
<key>UIDeviceFamily</key><array><integer>1</integer></array>
<key>UILaunchScreen</key><dict/>
</dict></plist>
"""


def build(out):
    app = os.path.join(out, "SwipeHost.app")
    os.makedirs(app, exist_ok=True)
    arch = subprocess.run(["uname", "-m"], capture_output=True, text=True).stdout.strip()
    sdk = subprocess.run(["xcrun", "--sdk", "iphonesimulator", "--show-sdk-path"],
                         capture_output=True, text=True, check=True).stdout.strip()
    swipe_check.sh(["xcrun", "-sdk", "iphonesimulator", "swiftc", "-O",
                    "-target", f"{arch}-apple-ios17.0-simulator", "-sdk", sdk,
                    "-o", os.path.join(app, "SwipeHost"), os.path.join(HERE, "swipe_host", "main.swift")])
    with open(os.path.join(app, "Info.plist"), "w") as fh:
        fh.write(PLIST.format(bundle=BUNDLE))
    swipe_check.sh(["codesign", "--force", "--sign", "-", app])
    return app


def gate():
    """The release gate (IOS_GATE=1, MEH-4167): one device, no site-cache
    A/B, no Safari history.back() rounds, so a run fits the free macOS
    minutes (about 12 minutes instead of 25)."""
    return os.environ.get("IOS_GATE") == "1"


def launch_env(env, url, source=None):
    """The environment for `simctl launch`. When a Vercel bypass secret is set
    and the URL is on the site under test (BYPASS_ORIGIN), the app gets it as
    BYPASS (simctl passes SIMCTL_CHILD_* through). Any other host — the
    example.com baseline — never sees it."""
    source = os.environ if source is None else source
    merged = dict(env if env is not None else source)
    secret = source.get("VERCEL_AUTOMATION_BYPASS_SECRET", "")
    origin = source.get("BYPASS_ORIGIN", "")
    merged.pop("SIMCTL_CHILD_BYPASS", None)
    if secret and origin and (url == origin or url.startswith(origin + "/")):
        merged["SIMCTL_CHILD_BYPASS"] = secret
    return merged


# Seconds to wait for the app's first line (LOAD). On a freshly booted runner
# simulator the first launches can hang without one line for minutes (runs
# 48683900974 and 48704982309, 11/12: three sessions of 180-240 s each, then
# the job's 20 minutes ran out); a working launch prints LOAD within seconds.
SILENT_S = 45


def launch(cmd, env, timeout, silent_s=None, stop_on_load=False):
    """Run the app, return (its output, silent). silent = it printed no LOAD
    line within silent_s, and was stopped then instead of at the timeout.
    stop_on_load ends the run at the first LOAD (the warm-up)."""
    import threading

    silent_s = SILENT_S if silent_s is None else silent_s
    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            errors="replace", env=env)
    lines = []
    reader = threading.Thread(target=lambda: lines.extend(iter(proc.stdout.readline, "")), daemon=True)
    reader.start()
    start = time.monotonic()
    silent = False
    while proc.poll() is None:
        now = time.monotonic() - start
        loaded = any(" LOAD " in ln for ln in list(lines))
        if stop_on_load and loaded:
            break
        if now > silent_s and not any(" LOAD " in ln for ln in list(lines)):
            silent = True
            break
        if now > timeout:
            break
        time.sleep(0.5)
    timed_out = proc.poll() is None and not (stop_on_load and not silent)
    if proc.poll() is None:
        proc.kill()
        proc.wait()
    reader.join(timeout=5)
    proc.stdout.close()
    out = "".join(lines)
    # An app that ended without one LOAD line never ran either.
    silent = silent or not any(" LOAD " in ln for ln in lines)
    if silent:
        out += f"\nSWIPEHOST silent — no LOAD within {silent_s}s"
    elif timed_out:
        out += "\nSWIPEHOST timeout"
    return out, silent


def warm_up(udid, env, deadline=None, tries=3):
    """Launch the app until it answers, before any recorded session. A launch
    that stays silent twice gets a simulator reboot (11/12: the first launches
    on a cold runner hung; later ones in the same job worked)."""
    url = BASELINE[0]
    cmd = ["xcrun", "simctl", "launch", "--console-pty", "--terminate-running-process",
           udid, BUNDLE, url, "1", BASELINE[1], "plain"]
    for attempt in range(1, tries + 1):
        _, silent = launch(cmd, launch_env(env, url), SILENT_S, SILENT_S, stop_on_load=True)
        subprocess.run(["xcrun", "simctl", "terminate", udid, BUNDLE], env=env, capture_output=True)
        if not silent:
            print(f"swipe_host: app answered on warm-up launch {attempt}")
            return True
        print(f"swipe_host: warm-up launch {attempt} silent", file=sys.stderr)
        if attempt == 2:
            if deadline is not None and time.monotonic() + 240 > deadline:
                return False
            try:
                subprocess.run(["xcrun", "simctl", "shutdown", udid], env=env, capture_output=True, timeout=60)
                subprocess.run(["xcrun", "simctl", "boot", udid], env=env, capture_output=True, timeout=60)
                subprocess.run(["xcrun", "simctl", "bootstatus", udid, "-b"], env=env, timeout=180,
                               capture_output=True)
            except subprocess.TimeoutExpired:
                print("swipe_host: simulator reboot timed out", file=sys.stderr)
                return False
    return False


def session(udid, out, name, url, rounds, selector, env=None, mode="plain", retry_until=None):
    """One launch: record, stream WebKit's swipe log, return (app log, frames)."""
    video = os.path.join(out, f"host-{name}.mp4")
    wk_path = os.path.join(out, f"host-{name}-webkit.log")
    wk_log = open(wk_path, "w")  # noqa: SIM115 — lives as long as the stream
    # Our app's lines only: `log stream` drops lines when it has too much to read
    # (1/1/2027), and the whole simulator at debug level is a lot.
    pred = ('process == "SwipeHost" AND (eventMessage CONTAINS "Swipe Snapshot"'
            ' OR eventMessage CONTAINS "hideContentUntilPendingUpdate" OR eventMessage CONTAINS "SnapshotRemoval"'
            ' OR eventMessage CONTAINS "ViewGestureController" OR eventMessage CONTAINS "SWIPEHOST")')
    wk = subprocess.Popen(["xcrun", "simctl", "spawn", udid, "log", "stream", "--level", "debug",
                           "--style", "compact", "--predicate", pred], stdout=wk_log, stderr=subprocess.STDOUT, env=env)
    rec_log = open(os.path.join(out, f"host-{name}-rec.log"), "w")
    rec = subprocess.Popen(["xcrun", "simctl", "io", udid, "recordVideo", "--codec=h264", "--force", video],
                           stdout=rec_log, stderr=subprocess.STDOUT, env=env)
    time.sleep(3)
    t_rec = time.monotonic()
    cmd = ["xcrun", "simctl", "launch", "--console-pty", "--terminate-running-process",
           udid, BUNDLE, url, str(rounds), selector, mode]
    app_log, silent = launch(cmd, launch_env(env, url), 120 + rounds * 30)
    t_end = time.monotonic()
    time.sleep(2)
    rec.send_signal(2)
    try:
        rec.wait(timeout=60)
    except subprocess.TimeoutExpired:
        rec.kill()
    wk.terminate()
    if silent:
        subprocess.run(["xcrun", "simctl", "terminate", udid, BUNDLE], env=env, capture_output=True)
        # A launch the app never answered: once more, with a new recording, when
        # a whole session still fits before the deadline (the frames of the
        # silent try would shift the control-frame placement).
        if retry_until is not None and time.monotonic() + 120 + rounds * 30 < retry_until:
            print(f"swipe_host [{name}]: app silent, launching once more", file=sys.stderr)
            return session(udid, out, name, url, rounds, selector, env, mode)
    with open(wk_path) as fh:
        wk_lines = [ln.rstrip() for ln in fh if "SWIPEHOST" not in ln]
    lines = [ln.strip() for ln in app_log.splitlines() if "SWIPEHOST" in ln]
    print(f"swipe_host [{name}]: app log ({len(lines)} lines), recorded {t_end - t_rec:.0f}s")
    for ln in lines:
        print("  app " + ln[ln.index("SWIPEHOST"):][:240])
    print(f"swipe_host [{name}]: WebKit log, {len(wk_lines)} lines")
    for ln in wk_lines[-60:]:
        print("  wk " + ln[-260:])
    a = flash_detect.frames(video, swipe_check.FPS)
    return lines, a, wk_lines


def wk_swipes(wk_lines):
    """Per swipe, from WebKit's own log: when the page was hidden until its
    next commit, when that commit came, and when the snapshot went. A snapshot
    removed before the commit leaves the gap Sapir's phone shows."""
    out, cur = [], None
    for ln in wk_lines:
        m = re.search(r"\d{4}-\d\d-\d\d (\d\d):(\d\d):(\d\d\.\d+)", ln)
        if not m:
            continue
        t = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
        if "Swipe Snapshot Removal" in ln and ln.rstrip().endswith("- start"):
            cur = {"start": t}
            out.append(cur)
        elif cur is None:
            continue
        elif "hideContentUntilPendingUpdate completed" in ln:
            cur.setdefault("shown", t)
        elif "hideContentUntilPendingUpdate" in ln:
            cur.setdefault("hidden", t)
        elif "removing snapshot" in ln:
            cur.setdefault("removed", t)
            last = re.findall(r"outstanding event occurred: (\w+)", " ".join(out_lines(wk_lines, cur, t)))
            cur["last_event"] = last[-1] if last else None
        elif "watchdog timer fired" in ln:
            cur["watchdog"] = True
    res = []
    for c in out:
        # «shown» is WebKit's "hideContentUntilPendingUpdate completed", so a hide
        # happened even when `log stream` dropped its line (1/1/2027, run
        # 53164862567: a third of one swipe's lines). The gap needs only these two.
        if not {"shown", "removed"} <= c.keys():
            res.append({"incomplete": sorted(c)})
            continue
        commit_ms = round((c["shown"] - c["hidden"]) * 1000) if "hidden" in c else None
        res.append({"commit_ms": commit_ms,
                    "gap_ms": round(max(0.0, c["shown"] - c["removed"]) * 1000),
                    "snapshot_ms": round((c["removed"] - c["start"]) * 1000),
                    "last_event": c.get("last_event"), "watchdog": c.get("watchdog", False)})
    return res


def out_lines(wk_lines, cur, until):
    """The log lines of one swipe, up to its removal."""
    sel = []
    for ln in wk_lines:
        m = re.search(r"\d{4}-\d\d-\d\d (\d\d):(\d\d):(\d\d\.\d+)", ln)
        if m:
            t = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + float(m.group(3))
            if cur["start"] <= t <= until:
                sel.append(ln)
    return sel


def analyse(name, lines, a):
    """Blank frames, placed on the app's clock by the control frame."""
    found, means = swipe_check.dark_frames(a)
    stamps = {}
    for ln in lines:
        m = re.search(r"SWIPEHOST (\d+\.\d+) (.*)", ln)
        if m:
            stamps.setdefault(m.group(2), float(m.group(1)))
    ctrl = stamps.get("CONTROL hide")
    swipes = sorted(v for k, v in stamps.items() if k.endswith("SWIPE_END"))
    rounds = sum(1 for k in stamps if k.startswith("ROUND") and " back " in f" {k} ")
    missing = [k for k in stamps if k.startswith("MISSING")]
    report = {"name": name, "frames": len(a), "blank": found, "control": None, "swipes": len(swipes),
              "missing": missing, "after_swipe": []}
    if ctrl is not None and found:
        # the control is the first blank frame the run makes on purpose
        first = found[0]["t"]
        offset = first - ctrl
        report["control"] = first
        for f in found[1:]:
            t_app = f["t"] - offset
            near = [round(t_app - s, 3) for s in swipes if -0.5 < t_app - s < 3]
            report["after_swipe"].append({**f, "since_swipe_end": near[0] if near else None})
    print(f"swipe_host [{name}]: {len(a)} frames, {len(found)} blank run(s), {len(swipes)} swipe(s), "
          f"{rounds} round(s) read back, control {'seen' if report['control'] is not None else 'NOT seen'}")
    for f in found:
        print(f"  blank {f['t']:7.2f}s  frame {f['frame']}  luma {f['luma']}  {f['frames']} frame(s)")
    for f in report["after_swipe"]:
        print(f"  after swipe: {f['since_swipe_end']}s after the swipe ended, {f['frames']} frame(s)")
    return report


def ios26(out):
    """An iOS 26 iPhone (Sapir's phone runs 26) under the newest Xcode 26 on
    the runner, or None. The workflow boots the default Xcode's newest
    runtime, which on macos-15 is iOS 18."""
    devs = sorted(glob.glob("/Applications/Xcode_26*.app/Contents/Developer"))
    if not devs:
        return None
    env = {**os.environ, "DEVELOPER_DIR": devs[-1]}
    import json
    rts = json.loads(subprocess.run(["xcrun", "simctl", "list", "runtimes", "-j"], env=env,
                                    capture_output=True, text=True).stdout or "{}").get("runtimes", [])
    rts = [r for r in rts if r.get("platform") == "iOS" and r.get("isAvailable") and r["version"].startswith("26")]
    if not rts:
        print("swipe_host: no iOS 26 runtime on this runner", file=sys.stderr)
        return None
    rt = rts[-1]
    phones = [d for d in rt.get("supportedDeviceTypes", []) if d["name"].startswith("iPhone")
              and "Pro" not in d["name"] and "Plus" not in d["name"] and "Air" not in d["name"]]
    if not phones:
        return None
    udid = subprocess.run(["xcrun", "simctl", "create", "swipe-ios26", phones[-1]["identifier"], rt["identifier"]],
                          env=env, capture_output=True, text=True).stdout.strip()
    if not udid:
        return None
    subprocess.run(["xcrun", "simctl", "boot", udid], env=env)
    subprocess.run(["xcrun", "simctl", "bootstatus", udid, "-b"], env=env, timeout=600, capture_output=True)
    print(f"swipe_host: iOS {rt['version']} {phones[-1]['name']} {udid}")
    return udid, env


def one_device(label, udid, env, app, origin, share, out, deadline=None):
    subprocess.run(["xcrun", "simctl", "ui", udid, "appearance", "dark"], env=env)
    subprocess.run(["xcrun", "simctl", "install", udid, app], env=env, check=True)
    if not warm_up(udid, env, deadline):
        print(f"swipe_host [{label}]: the app never answered a warm-up launch", file=sys.stderr)
    reports = []
    site = share or origin + "/producers"
    card = '[data-testid="producer-card"]'
    # site-cache: the same pages with every Intl formatter built once (an
    # A/B of lib/intl-cache.js on the live site, MEH-4167)
    # MEH-4167 (Sapir 10/12): the same Back on home, events and surprise bags,
    # 2 rounds each. They count for a found gap (1) but not for "proves
    # nothing" (2): a page with no card today (no live bag) is not a failure.
    # Before site-cache, which only matters until #6246 is on prod.
    for name, url, rounds, sel, mode in (
        ("baseline", BASELINE[0], 2, BASELINE[1], "plain"),
        ("site", site, ROUNDS, card, "plain"),
        ("page-home", origin + "/", 2, f'main {card}, main a[href*="/events/"]', "plain"),
        ("page-events", origin + "/events", 2, 'main a[href*="/events/"]', "plain"),
        ("page-rescue", origin + "/rescue", 2, 'main a[href*="/rescue/"]', "plain"),
        ("site-cache", site, ROUNDS, card, "cache"),
    ):
        # The gate skips the example.com baseline too: the warm-up already
        # proves the app runs, and the verdict reads only the site's pages.
        if gate() and name in ("site-cache", "baseline"):
            continue
        if deadline is not None and time.monotonic() > deadline:
            print(f"swipe_host [{label}-{name}]: skipped — over budget", file=sys.stderr)
            continue
        lines, a, wk_lines = session(udid, out, f"{label}-{name}", url, rounds, sel, env, mode, deadline)
        rep = analyse(f"{label}-{name}", lines, a)
        rep["webkit"] = wk_swipes(wk_lines)
        for k, sw in enumerate(rep["webkit"]):
            print(f"swipe_host [{label}-{name}] swipe {k}: {sw}")
        reports.append(rep)
    return reports


def run(udid, base, out):
    origin, share = swipe_check.split_base(base)
    try:
        app = build(out)
    except Exception as exc:  # noqa: BLE001 — the rest of the check still runs
        print(f"swipe_host: build failed — {exc}", file=sys.stderr)
        return 2
    # The default device runs before the iOS 26 one is created: booting a
    # simulator of the other Xcode first left the default one unable to
    # launch the app (run 48416288313, every default session timed out).
    # A budget keeps the job inside its limit (30 minutes, 20 for the gate).
    deadline = time.monotonic() + (GATE_BUDGET_S if gate() else BUDGET_S)
    reports = []
    for label in ("default",) if gate() else ("default", "ios26"):
        if time.monotonic() > deadline:
            print(f"swipe_host [{label}]: skipped — over the {BUDGET_S // 60}-minute budget", file=sys.stderr)
            break
        dev, env = udid, None
        if label == "ios26":
            if time.monotonic() + 600 > deadline:  # creating + booting it can take 10 minutes
                print("swipe_host [ios26]: skipped — not enough budget left to boot it", file=sys.stderr)
                break
            try:
                extra = ios26(out)
            except Exception as exc:  # noqa: BLE001 — iOS 26 is extra evidence
                print(f"swipe_host: iOS 26 device failed — {exc}", file=sys.stderr)
                extra = None
            if not extra:
                continue
            dev, env = extra
        try:
            reports += one_device(label, dev, env, app, origin, share, out, deadline)
        except Exception as exc:  # noqa: BLE001 — logged; the other device runs
            print(f"swipe_host [{label}]: stopped — {type(exc).__name__}: {exc}", file=sys.stderr)
    import json
    with open(os.path.join(out, "swipe-host.json"), "w") as fh:
        json.dump(reports, fh, indent=1)
    # WebKit's log is the instrument (the screen recorder misses short gaps:
    # 09/12 it never showed the control). A swipe the log does not cover
    # proves nothing.
    return verdict(reports)


def combine(*codes):
    """A flash found anywhere (1) is the result, even when another part proved
    nothing (2): a run that saw the bug must not read as "inconclusive".
    Lives here, not in back_check.py, so it is testable without selenium."""
    return 1 if 1 in codes else max(codes)


def verdict(reports):
    """1 = a gap or a blank frame after a swipe; 2 = the run proves nothing;
    0 = every swipe of every site session was timed and none had a gap."""
    sites = [r for r in reports if "-site" in r["name"]]
    pages = sites + [r for r in reports if "-page-" in r["name"]]
    timed = [sw for r in pages for sw in r["webkit"] if "gap_ms" in sw]
    if any(r["after_swipe"] for r in pages) or any(sw["gap_ms"] > 0 for sw in timed):
        return 1
    # A session that timed out or lost swipes must not hide behind another
    # session's timings: each one needs all ROUNDS swipes timed.
    short = [r["name"] for r in sites if sum("gap_ms" in sw for sw in r["webkit"]) < ROUNDS]
    if not sites or short or any(r["missing"] for r in reports):
        print(f"swipe_host: sessions without every swipe timed {short or '(no site session)'} — this run proves nothing",
              file=sys.stderr)
        return 2
    return 0

if __name__ == "__main__":
    import argparse

    p = argparse.ArgumentParser()
    p.add_argument("--base", required=True)
    p.add_argument("--udid", required=True)
    p.add_argument("--out", default="ios-sim-out")
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    sys.exit(run(args.udid, args.base, args.out))
