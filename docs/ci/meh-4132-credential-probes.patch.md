# Patch: uptime probe checks /api/health/whatsapp and /api/health/email (MEH-4132)

**Target:** `.github/workflows/uptime.yml`. `.github/**` is denied to CC edits (security.md), so the change is prepared here and committed through the web editor.

**Why:** WhatsApp and email fail open (`backend/app/services/whatsapp.py:9`, `services/email.py`). An expired, revoked or missing key sends nothing, and the visitor still reads «נשלח». On 01/12/2026 the staging WhatsApp token expired and was found by hand. `GET /api/health/whatsapp` and `GET /api/health/email` (MEH-4132) make one read-only call each (no message, no email, cached 10 minutes on the server); this patch makes the 30-minute uptime tick read them, exactly as it reads `/api/health/places` and `/api/health/ai`. A failure feeds the same `fail=1`, so two failing ticks open the uptime issue.

**Expected file sha256 after applying:** `a474aa23004e5f9023743d425afd139fbccc7f63256e03dff1e287c06a0df284`

**Apply after** MEH-4132 is released to production (until then both URLs 404 and the uptime run would fail), **and after** `curl -s https://mehamakor.co.il/api/health/whatsapp` and `/api/health/email` both answer `"status":"ok"`. A `missing_config` or `token_invalid` there means the production key is unset or dead: fix the key in Railway first, or the uptime issue opens on the first tick.

**Checked:** `git apply --check` on staging, `yaml.safe_load` on the result, `bash -n` on the probe step.

```diff
--- a/.github/workflows/uptime.yml	2026-12-01 21:25:29.077606826 +0000
+++ b/.github/workflows/uptime.yml	2026-12-01 21:25:29.094760088 +0000
@@ -19,7 +19,7 @@
 
 jobs:
   probe:
-    name: Probe /, /api/health/readiness, Google Places, the OSM map tiles and the user journey
+    name: Probe /, /api/health/readiness, Google Places, WhatsApp, email, the OSM map tiles and the user journey
     runs-on: ${{ (vars.CI_MODE == 'private' || github.event.repository.private) && 'self-hosted' || 'ubuntu-latest' }}
     timeout-minutes: 12
     env:
@@ -39,6 +39,11 @@
       # one token-free call (list models). AI fails open, so this is the only
       # signal that chat/moderation/bio/menu/risk went quietly "offline".
       AI_URL: https://mehamakor.co.il/api/health/ai
+      # MEH-4132: WhatsApp and email fail open (a dead key sends nothing and
+      # the visitor still reads «נשלח»). Each route makes one read-only call
+      # (no message, no email) and is cached 10 minutes on the server.
+      WHATSAPP_URL: https://mehamakor.co.il/api/health/whatsapp
+      EMAIL_URL: https://mehamakor.co.il/api/health/email
       GH_TOKEN: ${{ github.token }}
       GH_REPO: ${{ github.repository }}
     steps:
@@ -77,6 +82,16 @@
             echo "::warning::AI check not ok: $(printf '%s\n' "$abody" | head -n 1 | cut -c1-200)"
             fail=1
           fi
+          for pair in "WhatsApp|$WHATSAPP_URL" "Email|$EMAIL_URL"; do
+            name=${pair%%|*}; url=${pair#*|}
+            cbody=$(curl -sS --max-time 20 --retry 2 --retry-delay 5 -w '\n%{http_code}' "$url" || printf '\n000')
+            ccode=$(printf '%s\n' "$cbody" | tail -n 1)
+            echo "$url -> HTTP $ccode"
+            if [ "$ccode" != "200" ] || ! printf '%s\n' "$cbody" | grep -q '"status":"ok"'; then
+              echo "::warning::$name credentials check not ok: $(printf '%s\n' "$cbody" | head -n 1 | cut -c1-200)"
+              fail=1
+            fi
+          done
           hdr=$(curl -sS -o /dev/null -D - --max-time 20 --retry 2 --retry-delay 5 \
                   -e "$TILE_REFERER" -A "mehamakor-uptime-probe/1.0 (+https://mehamakor.co.il)" \
                   "$TILE_URL" 2>/dev/null | tr -d '\r' || true)
```
