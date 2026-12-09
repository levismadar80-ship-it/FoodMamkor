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
History:  MEH-4167 (creation, 09/12).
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


def session(udid, out, name, url, rounds, selector):
    """One launch: record, stream WebKit's swipe log, return (app log, frames)."""
    video = os.path.join(out, f"host-{name}.mp4")
    wk_path = os.path.join(out, f"host-{name}-webkit.log")
    wk_log = open(wk_path, "w")  # noqa: SIM115 — lives as long as the stream
    pred = ('eventMessage CONTAINS "Swipe Snapshot" OR eventMessage CONTAINS "hideContentUntilPendingUpdate"'
            ' OR eventMessage CONTAINS "SnapshotRemoval" OR eventMessage CONTAINS "ViewGestureController"'
            ' OR eventMessage CONTAINS "SWIPEHOST"')
    wk = subprocess.Popen(["xcrun", "simctl", "spawn", udid, "log", "stream", "--level", "debug",
                           "--style", "compact", "--predicate", pred], stdout=wk_log, stderr=subprocess.STDOUT)
    rec_log = open(os.path.join(out, f"host-{name}-rec.log"), "w")
    rec = subprocess.Popen(["xcrun", "simctl", "io", udid, "recordVideo", "--codec=h264", "--force", video],
                           stdout=rec_log, stderr=subprocess.STDOUT)
    time.sleep(3)
    t_rec = time.monotonic()
    try:
        res = subprocess.run(["xcrun", "simctl", "launch", "--console-pty", "--terminate-running-process",
                              udid, BUNDLE, url, str(rounds), selector],
                             capture_output=True, text=True, timeout=60 + rounds * 30)
        app_log = res.stdout + res.stderr
    except subprocess.TimeoutExpired as exc:
        app_log = (exc.stdout or b"").decode(errors="replace") if isinstance(exc.stdout, bytes) else (exc.stdout or "")
        app_log += "\nSWIPEHOST timeout"
    t_end = time.monotonic()
    time.sleep(2)
    rec.send_signal(2)
    try:
        rec.wait(timeout=60)
    except subprocess.TimeoutExpired:
        rec.kill()
    wk.terminate()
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
    return lines, a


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


def run(udid, base, out):
    origin, share = swipe_check.split_base(base)
    swipe_check.sh(["xcrun", "simctl", "ui", udid, "appearance", "dark"], check=False)
    try:
        app = build(out)
        swipe_check.sh(["xcrun", "simctl", "install", udid, app])
    except Exception as exc:  # noqa: BLE001 — the rest of the check still runs
        print(f"swipe_host: build/install failed — {exc}", file=sys.stderr)
        return 2
    reports = []
    for name, url, rounds, sel in (
        ("baseline", BASELINE[0], 2, BASELINE[1]),
        ("site", (share or origin + "/producers"), ROUNDS, '[data-testid="producer-card"]'),
    ):
        lines, a = session(udid, out, name, url, rounds, sel)
        reports.append(analyse(name, lines, a))
    import json
    with open(os.path.join(out, "swipe-host.json"), "w") as fh:
        json.dump(reports, fh, indent=1)
    if any(r["missing"] for r in reports) or any(r["control"] is None for r in reports):
        print("swipe_host: the control frame was not seen or a testing selector is missing — this run proves nothing",
              file=sys.stderr)
        return 2
    site = reports[-1]
    return 1 if site["after_swipe"] else 0


if __name__ == "__main__":
    import argparse

    p = argparse.ArgumentParser()
    p.add_argument("--base", required=True)
    p.add_argument("--udid", required=True)
    p.add_argument("--out", default="ios-sim-out")
    args = p.parse_args()
    os.makedirs(args.out, exist_ok=True)
    sys.exit(run(args.udid, args.base, args.out))
