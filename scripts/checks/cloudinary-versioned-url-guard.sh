#!/usr/bin/env bash
#
# Purpose:  Fail when a photo written into frontend code has a Cloudinary URL
#           without its version, so it is served by Cloudinary instead of our
#           own copy (MEH-4190).
# Does NOT: see a photo address that comes from the API or is built from parts.
#
# cloudinary-versioned-url-guard.sh — BLOCKING guard (MEH-4190).
#
# WHY THIS EXISTS
#   Our photos are served from the R2 copies on img.mehamakor.co.il, and
#   `optimizeCloudinary` (frontend/lib/cloudinary.js, r2Url) maps a Cloudinary
#   URL there only when it carries its version (`/upload/v1234/...`), because
#   the R2 key is built from the versioned path. A photo written into the code
#   without a version is silently loaded from Cloudinary on every visit:
#   measured 10/12, the home hero was the one direct Cloudinary request left on
#   the site, and Cloudinary bandwidth had not dropped at all.
#
# THE RULE
#   A literal https://res.cloudinary.com/dfzpscjks/image/upload/<path> in
#   frontend/app, frontend/components or frontend/lib must start <path> with
#   v<digits>/ (or be a transformed URL, whose first segment holds a comma).
#   Take the version from the asset's `secure_url` (Cloudinary Admin API).
#   A line that must stay unversioned carries `guard-ok: <reason>`.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

hits=$(grep -rnoE --include='*.js' --include='*.jsx' --include='*.ts' --include='*.tsx' \
  "res\.cloudinary\.com/dfzpscjks/image/upload/[A-Za-z0-9_.,:/-]+" \
  frontend/app frontend/components frontend/lib 2>/dev/null \
  | grep -vE "/upload/v[0-9]+/|/upload/[^/]*,[^/]*/" || true)

bad=""
while IFS= read -r hit; do
  [ -z "$hit" ] && continue
  file=${hit%%:*}; rest=${hit#*:}; line=${rest%%:*}
  if grep -q "guard-ok:" < <(sed -n "${line}p" "$file"); then continue; fi
  bad+="$hit"$'\n'
done <<< "$hits"

if [ -n "$bad" ]; then
  echo "::error::cloudinary-versioned-url-guard: a Cloudinary URL of our cloud without its version never loads from R2 (MEH-4190)."
  printf '%s' "$bad"
  echo "Fix: use the asset's secure_url (…/upload/v<version>/<path>), or add 'guard-ok: <reason>' on the line."
  exit 1
fi
echo "cloudinary-versioned-url-guard: OK"
