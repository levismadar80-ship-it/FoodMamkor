#!/usr/bin/env bash
#
# Module:   brand-lexicon-guard
# Purpose:  Turn docs/BRAND.md §7 "Anti-patterns (forbidden phrasings)" into a
#           red CI check. Every phrasing in that section survived to production
#           at least once and was then corrected BY HAND; §7 has said since
#           MEH-1652 that "האכיפה מתוכננת כ-lexicon check ב-CI", and no such
#           check existed.
# Touches:  nothing on a normal run — reads frontend/messages/*.json,
#           frontend/{app,components,lib,hooks}, backend/app and the baseline. Writes
#           scripts/checks/brand-lexicon-baseline.txt only under
#           --update-baseline.
# Does NOT: judge NEW copy, rank synonyms, or check tone. It decides one thing:
#           "did a phrase docs/BRAND.md §7 forbids enter the UI layer, and
#           nobody write it down". It does NOT cover emoji (owned by
#           frontend/__tests__/NoEmojiInComponents.test.js +
#           NoEmojiInMessages.test.js), raw colours (raw-color-tokens.sh) or
#           physical RTL properties (rtl-logical-props-guard.sh) — one owner
#           per fact (workflow.md Smell #1).
# Related:  docs/BRAND.md §7 (the SoT for every rule below — a rule here with no
#           line there is a bug HERE), docs/CORRECTIONS_CHECKS.md (which manual
#           correction each rule closes), scripts/checks/raw-color-tokens.sh
#           (the ratchet shape this copies, incl. the parsed-0 control and the
#           stale-line red).
# History:  MEH-3351 (creation — the correction classes Sapir kept fixing by
#           hand; BRAND.md §7 had asked for this since MEH-1652).
#           MEH-3655 (email bodies in triple-quoted strings are scanned;
#           «/י», «איש/אשת» and «אלייך» added).
#           MEH-3808 (singular-address: «שלך», «לך» and the other singular
#           second-person forms, ADR-037 amendment 24/11/2026).
#
# WHY A RATCHET AND NOT A HARD FAIL
#   Some live violations sit inside APPROVED user-facing copy whose rewording is
#   Sapir's call (rule 22), so a hard fail would be unlandable and the guard
#   would never ship. The baseline freezes exactly those, occurrence by
#   occurrence, with the reason written above them; anything else is red. The
#   file can only shrink — a baseline line that matches nothing is red too, so a
#   fixed string cannot leave a permanent licence behind.
#
# WHY A BASELINE AND NOT A `guard-ok:` MARKER
#   Most of the corpus is frontend/messages/*.json. JSON has no comments, so an
#   inline marker cannot reach the lines that matter. One suppression
#   mechanism, not two (Smell #1).
#
# USAGE
#   bash scripts/checks/brand-lexicon-guard.sh                    # the gate
#   bash scripts/checks/brand-lexicon-guard.sh --update-baseline  # regenerate
#   bash scripts/checks/brand-lexicon-guard.sh --self-test        # fixtures
#
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
BASELINE="$ROOT/scripts/checks/brand-lexicon-baseline.txt"

# Comments are prose and are stripped BEFORE matching: the repo documents these
# very phrasings in JSDoc and `//` headers ("מגזין, לא marketplace" appears in
# nine component headers, and three of those are block-comment CONTINUATION
# lines that start with prose).
#
# This is where raw-color-tokens.sh and z-index-tokens.sh have a declared blind
# spot — they test `^[[:space:]]*(\*|//|/\*|\{/\*)` per line, which a
# continuation line fails. Measured on this corpus, that blind spot produces 3
# false positives (Header.jsx:576, ProducerCard.jsx:842 and :894). A guard whose
# first run is 3/11 false teaches people to baseline things, so this one tracks
# `/* … */` and `{/* … */}` across lines instead, in strip_comments() below.
# Residual blind spot, unchanged and acceptable: an apostrophe or a `//` inside a
# string literal can mis-cut a line, which can only ever HIDE a match on that one
# line, never invent one.

# ---------------------------------------------------------------------------
# The rules. One TAB-separated row per mechanically checkable BRAND.md §7
# bullet:   id <TAB> forbidden-ERE <TAB> same-line-exception-ERE  ("-" = none)
#
# TAB is the delimiter precisely because every pattern contains `|`; an earlier
# draft used `|` and silently truncated every pattern at its first alternative
# (the self-test below is what caught it). `id` lands in the baseline, so
# renaming one invalidates its frozen lines on purpose.
#
# Hebrew final letters are spelled out rather than built from a stem: «יצרן»
# ends in ן (final nun) and «יצרנית» in נ, so no single stem covers both.
# ---------------------------------------------------------------------------
RULES=(
  # «יצרן/יצרנית» → «בית עסק» / «בעלי עסקים» (ADR-024). CARVE-OUT, MEH-1264
  # option A: legal precision keeps the Ministry of Health licence NAME, so
  # «רישיון יצרן» / «מספר רישיון יצרן» are allowed wherever they appear.
  $'yatzran\tיצרן|יצרנית|יצרנים|יצרניות\tרישיון[[:space:]]+יצרן\t'
  # «שכנות מבשלות» / «מהמטבח של השכן» — illegal-in-Israel framing.
  # «אוכל ביתי» left this rule 27/11/2026: Sapir allowed the phrase (MEH-3951).
  $'home-cooking\tשכנות[[:space:]]+מבשלות|מהמטבח[[:space:]]+של[[:space:]]+השכן\t-\t'
  # «marketplace» / «פלטפורמת מסחר» — DNA violation (magazine, not marketplace).
  # Case-insensitive: a capitalised «Marketplace» in a heading is exactly what
  # ships, and the first draft of this rule missed it (rule-5a reviewer, #4686).
  $'marketplace\tmarketplace|פלטפורמת[[:space:]]+מסחר\t-\ti'
  # The feature is «קבוצת רכישה / קבוצות רכישה» (Sapir 08/11/2026, MEH-2827).
  # §7 says the definite and prefixed forms follow the ban, so the ה is optional
  # on every word, and «קניה» (one yud) sits beside «קנייה». The first draft had
  # neither and missed «הקנייה הקבוצתית» (rule-5a reviewer, #4686).
  #
  # `(ה)?` and NOT `ה?`. A Hebrew letter is two UTF-8 bytes, and with no UTF-8
  # locale — which is this sandbox and may be the runner — `?` binds to the
  # SECOND byte only, so `ה?קנייה` matches nothing useful. Measured on a 5-line
  # fixture: `ה?` caught 1 of 5, `(ה)?` caught 5. `(ה|)` also works in grep but
  # mawk 1.3.4 rejects an empty alternative branch, and mawk is the awk here, so
  # the parenthesised-group-plus-`?` form is the one both accept. Every
  # quantifier in this file is on an ASCII char or on a group, for that reason.
  $'group-buy-term\tקבוצ(ת|ות)[[:space:]]+(ה)?רכש|(ה)?רכישה[[:space:]]+(ה)?קבוצתית|(ה)?קני(י)?ה[[:space:]]+(ה)?קבוצתית|(ה)?קניות[[:space:]]+(ה)?קבוצתיות\t-\t'
  # «מורשה»/«מורשים» in consumer copy — ADR-022 tier language is מאומת/מוצהר
  # only. Legal surfaces may use it, and «מורשה נגישות» is an unrelated
  # professional title (an external accessibility certifier), hence the
  # exception column.
  $'licensed-term\tמורשה|מורשים|מורשית|מורשות\tמורשה[[:space:]]+נגישות\t'
  # «ISSUE 01» / «SPRING 2026» — Mehamakor is not a periodical.
  $'periodical\tISSUE[[:space:]]+[0-9]{2}|(SPRING|SUMMER|AUTUMN|WINTER)[[:space:]]+20[0-9]{2}\t-\ti'
  # English boilerplate that shipped once (BRAND.md §7, first bullet).
  # `[[:space:]]+` not a literal space: "home  cooks" escaped the first draft.
  $'home-cooks\thome[[:space:]]+cooks\t-\ti'
  # Slash gender forms «מסכים/ה», «מארגן/ת», «ראה/תה» (BRAND.md §4/§9, ADR-037:
  # a neutral plural or a rewrite, never a slash). Found 18/11 in the
  # legacy-vs-today's-rules audit, in strings written before the rule; all 65
  # were reworded in the same PR (Sapir approved the table 18/11). The
  # suffix must END the word (space, punctuation or end of line follows), so
  # «תאריך/תמונה» is not a hit. No Hebrew range class: see `(ה)?` above.
  # MEH-3655: `/י` («ספר/י», the feminine imperative suffix) and «איש/אשת»
  # escaped the first list — he.json `report.reason_placeholder` and
  # `owner_story.contact_label` shipped with them.
  $'slash-gender\t/(ה|ת|תה|ית|ות|י)([[:space:]]|[[:punct:]]|$)|איש/אשת\t-\t'
  # «אלייך» — the double-yod pronoun is marked feminine; ADR-037 replaces it
  # with «אליכם» on every reader surface.
  # Admin copy may keep it (ADR-037: Sapir is the reader); a JSON line carries
  # no namespace, so such a line is baselined with its reason, not exempted here.
  $'feminine-address\tאלייך\t-\t'
  # Singular «you» pronoun suffixes: «שלך», «משלך», «לך», «אותך», «בשבילך», «אצלך»,
  # «עליך», «ממך», «איתך», «אליך», «בך», with an optional «ו» prefix (MEH-3808).
  # BRAND.md §9 (ADR-037, Sapir 24/11/2026): neutral wording by default
  # («המוצרים של העסק», «בחרו»), a generic plural («שלכם») on consumer
  # surfaces only when a pronoun cannot be avoided, never the singular. Until
  # 24/11 this comment said «שלך» / «לך» "are unmarked and stay"; §9 rules
  # them out, so new copy with them is red and the old copy is baselined
  # below until it is reworded (a separate card, the copy is Sapir's).
  #
  # The word must START after the start of the line, a space, `"`, `(`, `:`,
  # `>` (JSX text right after a tag), `}` or `-`:
  # «מלך», «הלך», «הולך», «שולך» contain «לך» but are other words. The
  # boundary is ASCII on purpose — a Hebrew-letter class or «» would be
  # multi-byte, and mawk (bytes) and gawk C.UTF-8 (characters) would then
  # start the match at different points and the baseline key would depend on
  # the awk (the forward-arrow note below has the measurement). The cost is a
  # blind spot: «שלך» right after «, ׳, `,`, an RLM mark, or a Hebrew prefix
  # letter other than ו («בשבילך» is listed) is not seen. None of these
  # occurs in the corpus today (rule-5a reviewer, PR #5279).
  # `:` is not only punctuation here: scan() greps `path:line:content`
  # records, so `^` can never match at the start of the CONTENT in the grep
  # pre-filter, and a «שלך» at column 0 (an email body in a triple-quoted
  # string) was dropped before awk saw it. The `:` before the content is
  # what lets that line through; awk then matches `^` on the content itself.
  # Final kaf «ך» only ever ends a word, so no end boundary is needed.
  # The suffixed forms «עבורך», «חשבונך», «סיסמתך», «באזורך», «ידך» (as in
  # «על ידך») were added after the MEH-3812 review found three of them left
  # in he.json; a general «…ך» suffix would hit «דרך», «ערך», «צריך».
  # Verbs in the singular past («פרסמת», «שמרת») are NOT checked: «ת» ends too
  # many unrelated words («משמרת», «מקבלת») for a pattern to tell them apart.
  $'singular-address\t(^|[[:space:]"(:>}-])(ו)?(שלך|משלך|לך|אותך|בשבילך|אצלך|עליך|ממך|איתך|אליך|בך|עבורך|חשבונך|סיסמתך|באזורך|ידך)\t-\t'
  # «אימייל» — the site says «מייל» (Sapir delegated the call 21/11, decided on
  # what Israeli services write: btl.gov.il «כתובת המייל», iec.co.il «חשבונית
  # במייל»; MEH-3665). Every prefix form («האימייל», «לאימייל») contains it.
  $'email-term\tאימייל\t-\t'
  # A forward / leads-to arrow is «←» in Hebrew (Sapir 21/11, MEH-3665): the
  # reading direction is right-to-left, so «A → B» points back at A. «→» stays
  # only where it LEADS a string («→ חזרה», «→ הקודם»). The hit is a Hebrew
  # letter, then at most two non-Hebrew, non-space characters (room for `\"`
  # and `)`), then «→»: a mid-sentence Hebrew arrow. English strings (en.json,
  # LTR, where «→» is right) and code like `${a} → ${b}` have no Hebrew letter
  # there. Letters are spelled out, not a range: see `(ה)?` above for why a
  # range class fails. The gap EXCLUDES Hebrew letters on purpose: with `.?.?`
  # gawk in a UTF-8 locale (the CI runner) starts the match one letter earlier
  # than mawk does (leftmost-longest), so the reported text, and with it the
  # baseline key, depended on which awk ran. Measured 21/11: self-test 23/23
  # under mawk, 22/23 under gawk C.UTF-8.
  # A process word the badge already says (Sapir 02/12, MEH-4159): «מאומת» or
  # «נבדק על ידינו» means we checked, so «נבדק ידנית» / «באופן ידני» beside it
  # repeats the label and reads as filler. Say what the business showed and
  # when we checked it. The terms and «תהליך הקבלה» say «בדיקת קבלה ידנית»,
  # a legal definition, which this pattern does not match. «נדרשת בדיקה ידנית»
  # (an admin moderation reason, moderation_common.py) names a step, not a
  # badge, and is exempt.
  $'redundant-check\tנבדק(ה|ו)?[[:space:]]+ידנית|בדקנו[[:space:]]+(אותו|אותה|אותם)[[:space:]]+ידנית|באופן[[:space:]]+ידני|בדיקה[[:space:]]+ידנית\tנדרשת[[:space:]]+בדיקה[[:space:]]+ידנית\t'
  # WhatsApp as THE contact channel (Sapir 08/12/2026, MEH-4459: «זה לא בהכרח
  # כפתור הווצאפ… תתקן את זה מהשורש»). A business picks its primary channel
  # (WhatsApp, phone, email, site, Instagram), so copy that promises «כפתור
  # הוואטסאפ» or «לשאול בוואטסאפ» is false for every business on another
  # channel. Write «כפתור יצירת הקשר» or «בוואטסאפ, בטלפון או בערוץ שבחרתם».
  # Copy shown only behind a WhatsApp gate (isWhatsAppPrimary, a wa.me link)
  # or naming a WhatsApp-only metric is baselined with that reason.
  # Both spellings count: וואטסאפ / ווטסאפ and ווצאפ / וואצאפ.
  # No `{m,n}` intervals: mawk 1.3.4 has none, so the in-between words are
  # spelled out.
  $'whatsapp-only-channel\tכפתור[[:space:]]+(ה)?וו(א)?(טס|צ)אפ|שיחה[[:space:]]+בוו(א)?(טס|צ)אפ|לחצו[[:space:]]+על[[:space:]]+(ה)?וו(א)?(טס|צ)אפ|(לשאול|לפנות|פונים|פונות)[[:space:]]+(את[[:space:]]+)?(אל[[:space:]]+)?(בית[[:space:]]+העסק[[:space:]]+|אליכם[[:space:]]+|ישירות[[:space:]]+)?בוו(א)?(טס|צ)אפ\t-\t'
  $'forward-arrow\t(א|ב|ג|ד|ה|ו|ז|ח|ט|י|כ|ך|ל|מ|ם|נ|ן|ס|ע|פ|ף|צ|ץ|ק|ר|ש|ת)[^אבגדהוזחטיכךלמםנןסעפףצץקרשת׳״[:space:]]?[^אבגדהוזחטיכךלמםנןסעפףצץקרשת׳״[:space:]]?[[:space:]]*→\t-\t'
)

# Every candidate file, one path per line, relative to the repo root.
list_files() {
  local repo="$1" d
  (
    cd "$repo" || exit 1
    [ -d frontend/messages ] && find frontend/messages -maxdepth 1 -type f -name '*.json'
    for d in app components lib hooks; do
      [ -d "frontend/$d" ] || continue
      find "frontend/$d" -type f \( -name '*.js' -o -name '*.jsx' -o -name '*.ts' -o -name '*.tsx' \) \
        -not -path '*/node_modules/*' -not -path '*/__tests__/*' \
        -not -name '*.test.*' -not -name '*.spec.*'
    done
    # The backend is in scope because user-facing Hebrew lives there: email
    # bodies and WhatsApp text, and the `detail=` strings that
    # backend/app/routers/CLAUDE.md REQUIRES be Hebrew. The rule-5a reviewer on
    # PR #4686 found «וקניות קבוצתיות פתוחות בוטלו» in a real cancellation
    # email at backend/app/services/booking_cancellations.py:258, which the
    # frontend-only scope could never have seen.
    [ -d backend/app ] && find backend/app -type f -name '*.py' -not -path '*/__pycache__/*'
  )
}

count_files() { list_files "$1" | grep -c . || true; }

# `path:line:content` for every line of every candidate file, with comments
# blanked out. A blanked line keeps its number, so every citation stays exact.
strip_comments() {
  local repo="$1"
  ( cd "$repo" || exit 1
    list_files "$repo" | tr '\n' '\0' | xargs -0 awk '
      # The position of a REAL `//` comment, or 0. A `//` preceded by `:` is a
      # URL scheme, not a comment. Treating it as one blanked the rest of the
      # line, so `<a href="https://x">קנייה קבוצתית</a>` slipped through —
      # found by the rule-5a reviewer on PR #4686 and reproduced with a fixture.
      function line_comment(s,   from, p, abs) {
        from = 1
        while (1) {
          p = index(substr(s, from), "//")
          if (p == 0) return 0
          abs = from + p - 1
          if (abs == 1 || substr(s, abs - 1, 1) != ":") return abs
          from = abs + 2
        }
      }
      FNR == 1 { inblock = 0; indoc = "" }
      {
        line = $0
        # JSON has no comments, and a `//` inside a Hebrew string is content.
        if (FILENAME ~ /\.json$/) { print FILENAME ":" FNR ":" line; next }
        out = ""
        if (FILENAME ~ /\.py$/) {
          # Python: `#` to end of line, plus triple-quoted blocks. Docstrings
          # matter more here than anywhere else — the §14 file-header contract
          # puts "מגזין, לא marketplace"-style prose in a module docstring, and
          # scanning those would make every compliant header a violation.
          #
          # MEH-3655: a triple-quoted string is a DOCSTRING only when it opens
          # the statement (nothing but whitespace or a r/u prefix before it on
          # the line) AND that statement is the first in its block: the
          # previous code line ends with `:` or there is none yet (module
          # docstring). Everything else (`_EMAIL_2_BODY = """\`) is a VALUE,
          # and its text is what a person reads. The first draft blanked every
          # `"""`, so onboarding_followup.py:97 («לקוח/ה אחד/ת ספציפי/ת») went
          # green while an email sent it. A value string keeps its text, and a
          # `#` inside it is content, not a comment.
          if (FNR == 1) prevcode = ""
          raw = line
          while (length(line)) {
            if (indoc != "") {
              i = index(line, indoc)
              if (i == 0) { if (!isdoc) out = out line; line = ""; break }
              if (!isdoc) out = out substr(line, 1, i - 1)
              line = substr(line, i + 3); indoc = ""; continue
            }
            d3 = index(line, "\"\"\""); q3 = index(line, "\x27\x27\x27")
            hc = index(line, "#")
            first = 0; kind = ""
            if (d3 && (!q3 || d3 < q3)) { first = d3; kind = "\"\"\"" }
            else if (q3)                { first = q3; kind = "\x27\x27\x27" }
            if (hc && (!first || hc < first)) { out = out substr(line, 1, hc - 1); line = ""; break }
            if (first) {
              out = out substr(line, 1, first - 1)
              isdoc = (out ~ /^[[:space:]]*[rRuU]?$/ && (prevcode == "" || prevcode ~ /:[[:space:]]*$/))
              line = substr(line, first + 3); indoc = kind; continue
            }
            out = out line; line = ""
          }
          # The trailing `# noqa` is stripped first, or `def f():  # noqa`
          # would not end in `:` and its docstring would be read as copy
          # (rule-5a reviewer, MEH-3655). Known blind spot, acceptable: a
          # value string alone on the line after `"key":` / `else:` is read as
          # a docstring. That can only HIDE a match, never invent one.
          if (raw !~ /^[[:space:]]*(#|$)/) { pc = raw; sub(/[[:space:]]+#.*$/, "", pc); prevcode = pc }
          print FILENAME ":" FNR ":" out
          next
        }
        while (length(line)) {
          if (inblock) { i = index(line, "*/"); if (i == 0) { line = ""; break }
                         line = substr(line, i + 2); inblock = 0; continue }
          lc = line_comment(line); bc = index(line, "/*")
          if (lc && (!bc || lc < bc)) { out = out substr(line, 1, lc - 1); line = ""; break }
          if (bc) { out = out substr(line, 1, bc - 1); line = substr(line, bc + 2); inblock = 1; continue }
          out = out line; line = ""
        }
        print FILENAME ":" FNR ":" out
      }' )
}

# Every violation, one record per OCCURRENCE: `path<TAB>line<TAB>id<TAB>match`.
#
# `grep -nHE` (not -o) is load-bearing: the comment filter has to see the WHOLE
# source line to tell prose from copy. The per-occurrence split therefore
# happens in awk, after the filter.
scan() {
  local repo="$1" stripped rule id pat allow
  [ "$(count_files "$repo")" -gt 0 ] || return 0
  stripped="$(mktemp)"
  strip_comments "$repo" > "$stripped"
  for rule in "${RULES[@]}"; do
    IFS=$'\t' read -r id pat allow flags <<<"$rule"
    ci=0; case "$flags" in *i*) ci=1 ;; esac
    grep ${ci:+$([ "$ci" = 1 ] && echo -i)} -E "$pat" "$stripped" 2>/dev/null \
      | awk -F: -v id="$id" -v pat="$pat" -v allow="$allow" -v ci="$ci" '
          {
            p=$1; l=$2; line=$0
            sub(/^[^:]*:[0-9]+:/, "", line)
            r = line
            # awk has no /i, so fold a copy and match positions against it. The
            # REPORTED text still comes from the original, so a capitalised
            # «Marketplace» is cited as written.
            if (ci) { pat = tolower(pat); orig = r; r = tolower(r) }
            while (match(r, pat)) {
              t = substr(ci ? orig : r, RSTART, RLENGTH)
              adv = RSTART + RLENGTH - 1; if (adv < 1) adv = 1
              # The exception is judged on the occurrence IN CONTEXT: a few
              # characters either side, so «רישיון יצרן» exempts the «יצרן»
              # inside it while a bare «יצרן» elsewhere on the line still counts.
              ctx = substr(r, (RSTART-24 > 0 ? RSTART-24 : 1), RLENGTH + 48)
              if (allow == "-" || ctx !~ allow) print p "\t" l "\t" id "\t" t
              if (ci) orig = substr(orig, adv + 1)
              r = substr(r, adv + 1)
            }
          }'
  done
  rm -f "$stripped"
}

keys_of() { awk -F'\t' '{ print $1 "\t" $3 "\t" $4 }' | LC_ALL=C sort; }
# `return 0` is load-bearing: a missing baseline is "nothing frozen", not an
# error, and `grep -v` over an empty file exits 1.
baseline_keys() { [ -f "$1" ] && grep -vE '^[[:space:]]*(#|$)' "$1" | LC_ALL=C sort; return 0; }

run() {
  local repo="$1" baseline="$2" label="$3"
  local files records current frozen new stale rc=0

  files="$(count_files "$repo")"
  # The parsed-0 control. Without it a wrong cwd, a rename or a broken find
  # prints "0 violations" and reads as PASS under run-all.sh.
  if [ "${files:-0}" -eq 0 ]; then
    echo "::error::${label}: parsed 0 files under frontend/messages + frontend/{app,components} — every result below is void, NOT passing." >&2
    return 1
  fi

  records="$(scan "$repo")"
  current="$(printf '%s\n' "$records" | grep . | keys_of)"
  frozen="$(baseline_keys "$baseline")"
  new="$(LC_ALL=C comm -23 <(printf '%s\n' "$current" | grep .) <(printf '%s\n' "$frozen" | grep .))"
  stale="$(LC_ALL=C comm -13 <(printf '%s\n' "$current" | grep .) <(printf '%s\n' "$frozen" | grep .))"

  echo "${label}: ${files} files scanned · $(printf '%s\n' "$current" | grep -c . || true) forbidden-phrasing occurrences · baseline $(printf '%s\n' "$frozen" | grep -c . || true) lines"

  if [ -n "$new" ]; then
    rc=1
    echo "::error::${label}: phrasing forbidden by docs/BRAND.md §7, not in the baseline:" >&2
    # `comm` emits one line per OCCURRENCE (the keys are a multiset), so collapse
    # to one row per key and print the count — an earlier draft printed n x n.
    printf '%s\n' "$new" | LC_ALL=C uniq -c | while read -r cnt key; do
      local p id m have
      IFS=$'\t' read -r p id m <<<"$key"
      have="$(printf '%s\n' "$frozen" | grep -cxF "$key" || true)"
      # m via ENVIRON, not -v: -v unescapes, so a match holding `\"` (a JSON
      # string's inner quote) never equalled itself and its line went unlisted.
      printf '%s\n' "$records" | M="$m" awk -F'\t' -v p="$p" -v id="$id" \
        '$1==p && $3==id && $4==ENVIRON["M"] { print "  - " $1 ":" $2 "  [" $3 "]  " $4 }' \
        | LC_ALL=C sort -u >&2
      printf '    (%s in baseline, %s now)\n' "$have" "$((have + cnt))" >&2
    done
    {
      echo "  docs/BRAND.md §7 names the approved replacement for each. The three that bite most often:"
      echo "    יצרן · יצרנית         → בית עסק · בעלי עסקים   (ADR-024; «רישיון יצרן» stays, MEH-1264)"
      echo "    קנייה/רכישה קבוצתית   → קבוצת רכישה            (Sapir 08/11/2026, MEH-2827)"
      echo "    מורשה · מורשים        → מאומת · מוצהר          (ADR-022; legal surfaces may keep it)"
      echo "  If the phrase IS the decision, run --update-baseline, write the reason above the line, and say why in the PR body."
    } >&2
  fi
  if [ -n "$stale" ]; then
    rc=1
    echo "::error::${label}: baseline line(s) that match nothing any more — the baseline must shrink, so remove them:" >&2
    printf '%s\n' "$stale" | LC_ALL=C uniq -c | while read -r cnt key; do
      printf '  - scripts/checks/brand-lexicon-baseline.txt: %s  (x%s)\n' "$key" "$cnt" >&2
    done
    echo "  Run --update-baseline (it only ever records what is live)." >&2
  fi
  return $rc
}

write_baseline() {
  {
    cat <<'HEAD'
# GENERATED by scripts/checks/brand-lexicon-guard.sh --update-baseline (MEH-3351)
# One line per OCCURRENCE of a phrasing docs/BRAND.md §7 forbids, in
# frontend/messages/*.json + frontend/{app,components}: path<TAB>rule<TAB>match.
# A forbidden phrasing not listed here fails the gate; a line here that matches
# nothing fails too. Shrinking this file is the point; growing it needs a reason
# in the PR body. Never edit by hand — regenerate.
#
# WHY EACH LINE BELOW IS STILL HERE (MEH-3351, 17/11/2026)
#
#   licensed-term · מורשים
#     he.json «בתי עסק מקומיים מורשים», the /experiences meta description.
#     ADR-022 says consumer tier language is מאומת/מוצהר only, so this IS a
#     violation — but the replacement is new user-facing copy and needs Sapir's
#     word-for-word approval (workflow rule 22). Hers, not CC's.
#
#   marketplace · marketplace · פלטפורמת מסחר   (messages/*.json)
#     All three strings read «מהמקור is NOT built like a marketplace» — the term
#     is used to deny it. BRAND.md §7 bans the word outright and carves out no
#     exception for the negated use. Rewording is new copy; Sapir's call.
#
#   marketplace · marketplace   (backend/app/services/producer_risk.py)
#     Not copy at all: it is the English SYSTEM PROMPT sent to Anthropic — "You
#     are a marketplace fraud detector for an Israeli local food directory".
#     §7 governs what a person reads on the site and in marketing; a model
#     instruction is neither, and the word is load-bearing there (it tells the
#     model what KIND of fraud to look for). Rewording it would change a
#     moderation prompt to satisfy a copy rule, which is the wrong trade.
#
# ADDED BY MEH-3655 (21/11/2026) — lines the guard could not see before.
# The reader-copy lines it surfaced (onboarding emails, he.json slash forms,
# account_deleted «אלייך», the chat FAQ «/ת») were reworded in MEH-3664 from
# Sapir's approved table and left the baseline.
#
#   feminine-address · אלייך   (he.json admin.*.call_script)
#     Admin copy: a phone script for a caller speaking to a named woman
#     business owner. ADR-037 keeps admin copy and named women feminine.
#
#   yatzran · יצרנית           (backend/app/services/producer_recipe_moderation.py)
#   licensed-term · מורשים     (backend/app/services/experience_moderation.py)
#     The Hebrew SYSTEM PROMPTS of the moderation models, same reason as the
#     producer_risk.py line above: a model instruction, not copy anyone reads.
#
# ADDED BY MEH-3808 (24/11/2026) — the singular-address rule.
#
#   singular-address · שלך · לך · אותך · …   (every file)
#     Copy written before BRAND.md §9 (ADR-037) addressed the reader in the
#     singular. §9 says neutral by default, a generic plural only on consumer
#     surfaces when a pronoun cannot be avoided, never the singular. Rewording
#     ~250 strings is new copy and needs Sapir's word-for-word approval
#     (workflow rule 22), so they are frozen here and reworded in batches from
#     an approved table; each batch deletes its lines with --update-baseline.
#     Admin copy and the outreach scripts to a named owner (he.json admin.*)
#     may stay as they are: ADR-037 keeps admin copy and named people as is.
#     backend/app/routers/chat.py SYSTEM_PROMPT lines («המשימה שלך: …») speak
#     to the model, not the reader — same as the producer_risk.py note above;
#     a reword batch leaves them alone.
#
# ADDED BY MEH-4459 (08/12/2026) — the whatsapp-only-channel rule.
#
#   whatsapp-only-channel · כפתור הוואטסאפ   (he.json dashboard.*)
#     The owner's insights count WhatsApp clicks on their own
#     (whatsapp_clicks); every other channel is the separate «קליקים על טלפון,
#     אתר ועוד» tile. These strings name that WhatsApp-only number, so they
#     are true for every business.
#   whatsapp-only-channel · לשאול בוואטסאפ   (he.json group_buys.delivery
#     .coverage_cta.known_city, dashboard insights scope)
#     The button opens a wa.me link to the business's number
#     (components/CoverageRequestCta.jsx), so it IS a WhatsApp action, and the
#     insights line counts presses of that button.
HEAD
    scan "$1" | keys_of
  } > "$2"
}

self_test() {
  local tmp pass=0 total=31 got
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  mkdir -p "$tmp/frontend/messages" "$tmp/frontend/components" \
           "$tmp/frontend/components/__tests__" "$tmp/backend/app/services"

  printf '{ "a": "העסק הוא יצרן מקומי", "b": "מורשה נגישות חיצוני", "c": "אני מעל גיל 18 ומסכים/ה", "d": "תאריך/תמונה" }\n' > "$tmp/frontend/messages/he.json"
  # Case 8 is anchored to a real repo file (MEH-1909): ProducerCard.jsx:841-842
  # is a two-line block comment whose SECOND line starts with prose and names
  # marketplace. A per-line comment test reports it; this corpus must not.
  cat > "$tmp/frontend/components/Card.jsx" <<'FIX'
// Does NOT: own a route ("מגזין, לא marketplace" — overlay only)
export default function Card() {
  /* MEH-1210: price removed from discovery cards
     — exact prices are a marketplace signal; they stay at product level */
  return <p>מספר רישיון יצרן: 123 · הזמנה בקנייה קבוצתית</p>;
}
FIX
  printf 'it("x", () => { expect("יצרן").toBe("יצרן"); });\n' > "$tmp/frontend/components/__tests__/Card.test.jsx"

  # Cases 9-12 each pin a finding from the rule-5a review of PR #4686. Every one
  # of them PASSED the first draft of this guard, which is why they are here:
  # a self-test that only covers what already worked is not evidence.
  cat > "$tmp/frontend/components/Url.jsx" <<'URL'
export const L = () => <a href="https://mehamakor.co.il/x">הקנייה הקבוצתית</a>;
export const M = () => <h2>Marketplace</h2>;
URL
  cat > "$tmp/backend/app/services/mail.py" <<'PYF'
"""
Module:   mail
Purpose:  send mail.
Does NOT: own a route ("מגזין, לא marketplace").
"""
BODY = "הרשמות וקניות קבוצתיות פתוחות בוטלו"  # יצרן in a trailing comment
PYF

  # Cases 15-19 (MEH-3655). Each one is green on the guard after the change
  # and red on the guard before it: run `--self-test` on the parent of this
  # commit to see 14/19.
  # Cases 20-23 (MEH-3665). Case 20 is the text of he.json
  # `guides.business_story.body.b34` as it read before MEH-3665 turned its arrow
  # to «←» («פרטים טכניים (36 שעות תסיסה) → אמינות»); case 21 is the shape of
  # `producer.detail.back_label`. The English arrow sits in its own file, so
  # case 22 can fail on its own and is not implied by case 21's count.
  cat > "$tmp/frontend/components/Arrow.jsx" <<'AR'
export const A = () => <li>פרטים טכניים (36 שעות תסיסה) → אמינות</li>;
export const B = () => <a>→ חזרה</a>;
export const D = () => <p>שלחו לנו אימייל</p>;
export const E = () => <p>בית העסק הציג מסמך שנבדק ידנית. אישרנו באופן ידני.</p>;
export const F = () => <p>אחרי בדיקת קבלה ידנית של התקנון</p>;
AR
  # Case 31 (MEH-4459): lines 1-3 are the he.json strings Sapir caught before
  # 08/12 (about_business.faq.new_site, order_sheet.no_slots,
  # faq.analytics); lines 4-5 are their channel-neutral replacements.
  cat > "$tmp/frontend/components/WaOnly.jsx" <<'WA'
export const A = () => <p>וכפתור שפותח שיחה בוואטסאפ.</p>;
export const B = () => <p>אפשר לשאול את בית העסק בוואטסאפ.</p>;
export const C = () => <p>כמה לחצו על הווצאפ, מאילו ערים</p>;
export const D = () => <p>וכפתור שפותח שיחה איתכם, בוואטסאפ, בטלפון או בערוץ שבחרתם.</p>;
export const E = () => <p>כמה לחצו על כפתור יצירת הקשר. אפשר לפנות לבית העסק ולשאול.</p>;
WA
  cat > "$tmp/frontend/components/EnArrow.jsx" <<'EN'
export const C = () => <a>Next →</a>;
EN
  cat > "$tmp/frontend/components/Slash.jsx" <<'SL'
export const A = () => <input placeholder="ספר/י מה הבעיה" />;
export const B = () => <label>שם איש/אשת הקשר</label>;
export const C = () => <p>אישור בדרך אלייך</p>;
SL
  # Cases 24-27 (MEH-3808). Case 24 is the text of he.json
  # `recipes.dashboard.empty_description` before MEH-3807 reworded it; case 26
  # is three real words that CONTAIN «לך» and are not the pronoun.
  cat > "$tmp/frontend/components/You.jsx" <<'YOU'
export const A = () => <p>מתכון מקדם את המוצרים שלך. שתפו איך משתמשים בהם בבית.</p>;
export const B = () => <p>"ולך יש לוח בקרה משלך"</p>;
export const C = () => <p>הלך המלך הולך</p>;
export const D = () => <p>המוצרים של העסק, ובחרו מה מתאים לכם</p>;
export const E = () => <p>מקום שמרכז עבורך אוכל. סיסמתך קצרה</p>;
YOU
  # Case 28: column 0 inside an email body, the shape of
  # backend/app/services/auth_emails.py (a triple-quoted value string).
  cat > "$tmp/backend/app/services/mail3.py" <<'PY3'
BODY = """\
שלך,
הצוות
"""
PY3
  # Anchored to backend/app/services/onboarding_followup.py:80-97 — an email
  # body assigned from a triple-quoted string, beside real docstrings.
  cat > "$tmp/backend/app/services/mail2.py" <<'PY2'
"""
Module:   mail2 — לקוח/ה in a module docstring is prose.
"""
def f():  # noqa: D401
    """מסכים/ה in a function docstring is prose."""
    return 1

_EMAIL_2_BODY = """\
שלום,
לקוח/ה חדש/ה # this hash is text, not a comment
"""
PY2

  got="$(scan "$tmp" | keys_of)"
  rec="$(scan "$tmp")"

  _has()   { printf '%s\n' "$got" | grep -qF "$1"; }
  _hasnt() { ! printf '%s\n' "$got" | grep -qF "$1"; }

  _has $'frontend/messages/he.json\tyatzran\tיצרן' \
    && { pass=$((pass+1)); echo "  ok  1  plain «יצרן» in a message value is caught"; } \
    || echo "  FAIL 1  plain «יצרן» in a message value was NOT caught"
  _hasnt $'Card.jsx\tyatzran' \
    && { pass=$((pass+1)); echo "  ok  2  «רישיון יצרן» (the licence name) is exempt"; } \
    || echo "  FAIL 2  «רישיון יצרן» was flagged — the MEH-1264 carve-out is broken"
  _has $'frontend/messages/he.json\tslash-gender\t/ה' \
    && { pass=$((pass+1)); echo "  ok 13  a slash gender form «מסכים/ה» is caught"; } \
    || echo "  FAIL 13  «מסכים/ה» was NOT caught"
  [ "$(printf '%s\n' "$got" | grep -cF $'frontend/messages/he.json\tslash-gender')" -eq 1 ] \
    && { pass=$((pass+1)); echo "  ok 14  «תאריך/תמונה» (two words, no suffix) is not a slash form"; } \
    || echo "  FAIL 14  «תאריך/תמונה» was flagged as a slash form"
  _hasnt $'Card.jsx\tmarketplace' \
    && { pass=$((pass+1)); echo "  ok  3  «marketplace» inside a // comment is prose"; } \
    || echo "  FAIL 3  a comment mentioning marketplace was flagged"
  _has $'frontend/components/Card.jsx\tgroup-buy-term\tקנייה קבוצתית' \
    && { pass=$((pass+1)); echo "  ok  4  «קנייה קבוצתית» in JSX text is caught"; } \
    || echo "  FAIL 4  «קנייה קבוצתית» in JSX text was NOT caught"
  _hasnt 'Card.test.jsx' \
    && { pass=$((pass+1)); echo "  ok  5  __tests__ is out of scope"; } \
    || echo "  FAIL 5  a __tests__ file was scanned"
  _hasnt $'he.json\tlicensed-term' \
    && { pass=$((pass+1)); echo "  ok  6  «מורשה נגישות» (a professional title) is exempt"; } \
    || echo "  FAIL 6  «מורשה נגישות» was flagged as the regulatory term"
  # Not `_hasnt marketplace` — case 3 already covers the `//` form. This is the
  # continuation line specifically, which is why it cites a line number.
  [ "$(printf '%s\n' "$got" | grep -cF $'Card.jsx\tmarketplace')" -eq 0 ] \
    && { pass=$((pass+1)); echo "  ok  8  a block-comment CONTINUATION line is prose too"; } \
    || echo "  FAIL 8  a block-comment continuation line was flagged"
  _has $'frontend/components/Url.jsx\tgroup-buy-term\tהקנייה הקבוצתית' \
    && { pass=$((pass+1)); echo "  ok  9  a \`//\` inside a URL does not hide the rest of the line"; } \
    || echo "  FAIL 9  the URL scheme blanked the line and hid the match"
  _has $'frontend/components/Url.jsx\tmarketplace\tMarketplace' \
    && { pass=$((pass+1)); echo "  ok 10  «Marketplace» is caught, and cited with its real case"; } \
    || echo "  FAIL 10  a capitalised «Marketplace» escaped"
  _has $'backend/app/services/mail.py\tgroup-buy-term\tקניות קבוצתיות' \
    && { pass=$((pass+1)); echo "  ok 11  a Hebrew email body in backend/app is in scope"; } \
    || echo "  FAIL 11  user-facing Hebrew in the backend was not scanned"
  [ "$(printf '%s\n' "$got" | grep -cF $'mail.py\tmarketplace')" -eq 0 ] \
    && [ "$(printf '%s\n' "$got" | grep -cF $'mail.py\tyatzran')" -eq 0 ] \
    && { pass=$((pass+1)); echo "  ok 12  a Python docstring and a trailing # comment are prose"; } \
    || echo "  FAIL 12  prose in a Python docstring or # comment was flagged"
  _has $'frontend/components/Slash.jsx\tslash-gender\t/י' \
    && { pass=$((pass+1)); echo "  ok 15  the feminine-imperative slash «ספר/י» is caught"; } \
    || echo "  FAIL 15  «ספר/י» was NOT caught"
  _has $'frontend/components/Slash.jsx\tslash-gender\tאיש/אשת' \
    && { pass=$((pass+1)); echo "  ok 16  «איש/אשת» is caught"; } \
    || echo "  FAIL 16  «איש/אשת» was NOT caught"
  _has $'frontend/components/Slash.jsx\tfeminine-address\tאלייך' \
    && { pass=$((pass+1)); echo "  ok 17  the marked pronoun «אלייך» is caught (ADR-037)"; } \
    || echo "  FAIL 17  «אלייך» was NOT caught"
  [ "$(printf '%s\n' "$rec" | awk -F'\t' '$1 ~ /mail2\.py$/ && $2 == 10 && $3 == "slash-gender"' | grep -c .)" -eq 2 ] \
    && { pass=$((pass+1)); echo "  ok 18  an email body assigned from a triple-quoted string is scanned, past a #"; } \
    || echo "  FAIL 18  the triple-quoted email body was treated as a docstring"
  [ "$(printf '%s\n' "$rec" | awk -F'\t' '$1 ~ /mail2\.py$/ && $2 != 10' | grep -c .)" -eq 0 ] \
    && { pass=$((pass+1)); echo "  ok 19  module and function docstrings are still prose"; } \
    || echo "  FAIL 19  a real docstring was scanned as copy"
  _has $'frontend/components/Arrow.jsx\tforward-arrow\tה) →' \
    && { pass=$((pass+1)); echo "  ok 20  a mid-sentence Hebrew «→» is caught"; } \
    || echo "  FAIL 20  a mid-sentence Hebrew «→» was NOT caught"
  [ "$(printf '%s\n' "$got" | grep -cF $'Arrow.jsx\tforward-arrow')" -eq 1 ] \
    && { pass=$((pass+1)); echo "  ok 21  a leading «→ חזרה» is a back arrow, not a hit"; } \
    || echo "  FAIL 21  «→ חזרה» was flagged, or the count is off"
  _hasnt $'frontend/components/EnArrow.jsx\tforward-arrow' \
    && { pass=$((pass+1)); echo "  ok 22  an English «Next →» (LTR) is not a hit"; } \
    || echo "  FAIL 22  an English «Next →» was flagged"
  _has $'frontend/components/Arrow.jsx\temail-term\tאימייל' \
    && { pass=$((pass+1)); echo "  ok 23  «אימייל» is caught (the site writes «מייל»)"; } \
    || echo "  FAIL 23  «אימייל» was NOT caught"
  _has $'frontend/components/You.jsx\tsingular-address\t שלך' \
    && { pass=$((pass+1)); echo "  ok 24  the singular «שלך» is caught (BRAND.md §9)"; } \
    || echo "  FAIL 24  «שלך» was NOT caught"
  _has $'frontend/components/You.jsx\tsingular-address\t"ולך' \
    && _has $'frontend/components/You.jsx\tsingular-address\t משלך' \
    && { pass=$((pass+1)); echo "  ok 25  «ולך» after a quote and «משלך» are caught"; } \
    || echo "  FAIL 25  «ולך» or «משלך» was NOT caught"
  [ "$(printf '%s\n' "$rec" | awk -F'\t' '$1 ~ /You\.jsx$/ && $2 == 3' | grep -c .)" -eq 0 ] \
    && { pass=$((pass+1)); echo "  ok 26  «הלך», «המלך», «הולך» are other words, not hits"; } \
    || echo "  FAIL 26  a word that only contains «לך» was flagged"
  [ "$(printf '%s\n' "$rec" | awk -F'\t' '$1 ~ /You\.jsx$/ && $2 == 4' | grep -c .)" -eq 0 ] \
    && { pass=$((pass+1)); echo "  ok 27  neutral wording and the plural «לכם» are not hits"; } \
    || echo "  FAIL 27  neutral or plural wording was flagged"
  _has $'frontend/components/You.jsx\tsingular-address\t עבורך' \
    && _has $'frontend/components/You.jsx\tsingular-address\t סיסמתך' \
    && { pass=$((pass+1)); echo "  ok 29  the suffixed forms «עבורך», «סיסמתך» are caught (MEH-3812 review)"; } \
    || echo "  FAIL 29  «עבורך» or «סיסמתך» was NOT caught"
  [ "$(printf '%s\n' "$rec" | awk -F'\t' '$1 ~ /mail3\.py$/ && $2 == 2 && $3 == "singular-address"' | grep -c .)" -eq 1 ] \
    && { pass=$((pass+1)); echo "  ok 28  «שלך» at column 0 of an email body is caught"; } \
    || echo "  FAIL 28  «שלך» at column 0 was NOT caught (the grep pre-filter dropped it)"
  # Case 30 (MEH-4159): he.json `badges.verified.tooltip` before 02/12 read
  # «…פטור רשמי שנבדק ידנית.»; line 6 is the legal «בדיקת קבלה ידנית».
  [ "$(printf '%s\n' "$rec" | awk -F'\t' '$1 ~ /Arrow\.jsx$/ && $2 == 4 && $3 == "redundant-check"' | grep -c .)" -ge 1 ] \
    && [ "$(printf '%s\n' "$rec" | awk -F'\t' '$1 ~ /Arrow\.jsx$/ && $2 == 5 && $3 == "redundant-check"' | grep -c .)" -eq 0 ] \
    && { pass=$((pass+1)); echo "  ok 30  «נבדק ידנית» / «באופן ידני» are caught, «בדיקת קבלה ידנית» is not"; } \
    || echo "  FAIL 30  redundant «ידנית» was not caught, or the legal term was flagged"
  [ "$(printf '%s\n' "$rec" | awk -F'\t' '$1 ~ /WaOnly\.jsx$/ && $2 <= 3 && $3 == "whatsapp-only-channel"' | cut -f2 | sort -u | grep -c .)" -eq 3 ] \
    && [ "$(printf '%s\n' "$rec" | awk -F'\t' '$1 ~ /WaOnly\.jsx$/ && $2 >= 4 && $3 == "whatsapp-only-channel"' | grep -c .)" -eq 0 ] \
    && { pass=$((pass+1)); echo "  ok 31  WhatsApp as the only channel is caught, the neutral wording is not"; } \
    || echo "  FAIL 31  a WhatsApp-only line was missed, or the neutral wording was flagged"
  # The parsed-0 control must itself FAIL, not pass quietly.
  if run "$tmp/frontend" /dev/null "control" >/dev/null 2>&1; then
    echo "  FAIL 7  parsed-0 control PASSED — a wrong cwd would read as green"
  else
    pass=$((pass+1)); echo "  ok  7  parsed-0 control fails loudly"
  fi

  echo "self-test: ${pass}/${total}"
  [ "$pass" -eq "$total" ]
}

case "${1:-}" in
  --update-baseline) write_baseline "$ROOT" "$BASELINE"; echo "baseline written: $BASELINE"; exit 0 ;;
  --self-test)       self_test; exit $? ;;
  "")                ;;
  *)                 echo "unknown argument: $1" >&2; exit 2 ;;
esac

# The self-test runs FIRST and a failure voids the gate: a scanner that cannot
# tell the licence name from the banned word is not evidence about the repo.
if ! self_test >/dev/null 2>&1; then
  echo "::error::brand-lexicon-guard: --self-test FAILED, so this run proves nothing about the repo. Run with --self-test to see which case broke." >&2
  exit 1
fi
run "$ROOT" "$BASELINE" "brand-lexicon"
