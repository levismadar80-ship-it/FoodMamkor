#!/usr/bin/env bash
# Boots the newest plain iPhone simulator of the runner and hands its id to the
# next steps as $UDID. Used by both jobs of .github/workflows/ios-safari-check.yml.
set -euo pipefail
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
d = json.load(sys.stdin)["devices"]
ios = sorted((k for k in d if "iOS" in k), key=lambda k: [int(x) for x in k.rsplit("iOS-", 1)[1].split("-")])
for rt in reversed(ios):
    for dev in d[rt]:
        if dev["name"].startswith("iPhone") and "Pro" not in dev["name"] and "Plus" not in dev["name"]:
            print(dev["udid"]); sys.exit(0)
sys.exit("no iPhone simulator")')
xcrun simctl boot "$UDID"
xcrun simctl bootstatus "$UDID" -b
xcrun simctl list devices | grep "$UDID"
echo "UDID=$UDID" >> "$GITHUB_ENV"
