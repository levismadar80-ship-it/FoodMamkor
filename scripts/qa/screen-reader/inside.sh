#!/usr/bin/env bash
# Runs inside the container (Dockerfile). Opens $URL, presses H $HEADINGS times
# and Tab $TABS times, and leaves Orca's own log of what it said in /tmp/orca.log.
export DISPLAY=:77 HOME=/root LANG=C.UTF-8
Xvfb :77 -screen 0 1280x900x24 > /dev/null 2>&1 &
sleep 1
openbox > /dev/null 2>&1 &
gsettings set org.gnome.desktop.interface toolkit-accessibility true
/usr/libexec/at-spi-bus-launcher --launch-immediately > /dev/null 2>&1 &
sleep 1
orca --debug-file=/tmp/orca.log --replace > /tmp/orca.out 2>&1 &
sleep 4

flags=(--force-renderer-accessibility --no-first-run --disable-features=Translate --test-type --lang=he)
# Root in a throw-away container: Chromium refuses its own sandbox there.
flags+=(--no-sandbox --user-data-dir=/tmp/profile --window-size=1280,900)
[[ -n "${HTTPS_PROXY:-}" ]] && flags+=(--proxy-server="$HTTPS_PROXY")
"$BROWSER" "${flags[@]}" "$URL" > /tmp/browser.out 2>&1 &

# Loaded = Orca says so; a page with nothing to load never does, so 20 s at most.
for _ in $(seq 40); do
  grep -aq "SPEECH OUTPUT: 'Page has" /tmp/orca.log 2> /dev/null && break
  sleep 0.5
done
sleep 1
press() { for _ in $(seq "$2"); do xdotool key "$1"; sleep 0.8; done; }
(( HEADINGS > 0 )) && press h "$HEADINGS"
(( TABS > 0 )) && press Tab "$TABS"
sleep 1

# One line per phrase. Orca echoes the key itself first: that becomes the mark
# of a new step.
grep -a "SPEECH OUTPUT" /tmp/orca.log | sed -E "
  s/^[0-9:.]+ - SPEECH OUTPUT: '(.*)' \{'(established|family)'.*$/\1/
  s/^h$/> next heading/
  s/^tab$/> Tab/"
