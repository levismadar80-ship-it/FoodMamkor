# מהמקור — בדיקת כל הפיצ'רים
> קרא CLAUDE.md קודם. זה קובץ בדיקות — לא לממש פיצ'רים חדשים.

---

## Playwright E2E (MEH-126) — תשתית אוטומטית

### הרצה מקומית

```bash
cd frontend

# Against local dev server (start it first):
npm run dev          # terminal 1 — http://localhost:3000
npm run test:e2e     # terminal 2

# Against any deployed URL:
TEST_URL=https://staging.mehamakor.online npm run test:e2e

# View HTML report (generated only in CI or on failure):
npm run test:e2e:report
```

### מבנה קבצים

```
frontend/e2e/
  flows/                        ← 5 critical-path flows (MEH-126)
    01-home-load.spec.ts          homepage h1 + hero-search + zero JS errors
    02-search-producer.spec.ts    hero search → /producers?q=
    03-view-producer-detail.spec.ts  click card → detail h1 + CTA
    04-whatsapp-click.spec.ts     WA CTA click → analytics beacon fires
    05-map-navigation.spec.ts     /map loads + centered on Israel
  rtl.spec.ts                   ← RTL layout regression (existing)
  screenshots.spec.ts           ← Visual smoke + issue reporter (existing)
```

### CI — GitHub Actions (e2e.yml)

Triggers on every PR targeting `staging` or `main`. Tests run against the **Vercel preview URL** for that PR — not shared staging. Flow:

1. Wait for Vercel deployment to complete (up to 5 min via `patrickedqvist/wait-for-vercel-preview`)
2. Set `TEST_URL` to the preview URL
3. Run `playwright test` (Chromium, desktop + mobile)
4. Upload `playwright-report/` artifact on failure

No extra secrets needed — only the auto-provided `GITHUB_TOKEN`.

**One E2E run at a time (MEH-2398).** The steps above are older than MEH-1044: the job now builds the frontend on `localhost`. A PR, a merge-queue batch (MEH-2973) and, since 30/12/2026, a push to staging (MEH-4467, to cut Railway's bill) and, since 01/01/2027, a manual run on any branch but `staging` also start their own backend and database on the runner. Only the nightly and a manual run on `staging` call the **one** Railway staging backend (`E2E_API_URL` in `e2e.yml`), so a fault that lives only on the real server shows there. When every run called it, parallel runs from several PRs filled its connection pool and ended with 0 tests executed ("ZERO COVERAGE"). The Chromium job and the WebKit shadow job each sit in a job-level concurrency group on those runs (`e2e-staging-backend-<shard>`, `e2e-staging-backend-webkit`, `cancel-in-progress: false`), so runs queue instead of overlapping. The blocking WebKit core job (MEH-3153) joins `e2e-staging-backend-webkit` on those runs; on every other run it gets its own group, like the Chromium shards.

**Burn-in of changed specs (MEH-4371).** On a ready PR with `merge-queue` or `run-e2e`, and on a queue batch, in public CI mode (MEH-4782), the `e2e-burn-in` job runs the specs the PR adds or changes (at most 3, most changed lines first) ten times on desktop and mobile with retries 0, fewer times when they hold many tests (cap ~800 executions). It has its own group per run and blocks the PR since 01/01/2027 (MEH-4467, after 11 green runs of 11), through a queue condition in `.mergify.yml` and, with `run-e2e`, through `E2E gate` (on a queue batch it only reports), and is fixed under the flaky rule (MEH-4365). Its report is the `e2e-burn-in-report` artifact.

GitHub keeps only **one pending** job per group. With 3+ PRs waiting, an older pending E2E job is cancelled by a newer one. A `cancelled` E2E on a PR therefore means "superseded in the queue", not a pass and not a failure (workflow rule 21): re-run it when the queue clears. E2E carries no merge vote, so this never blocks a merge.

**On a PR, E2E runs when the diff touches the frontend or backend paths, or with the `run-e2e` label (MEH-2956; label-only from MEH-2779 until then).** `E2E gate` then requires `success` from a suite the paths said should run: `skipped` or `cancelled` no longer pass. The history of the label-only period follows. Running it on every push of every PR, behind that one-at-a-time queue, made jobs wait up to 14 hours (measured 4–6/11/2026), and most were cancelled before anyone read them. Now a PR gets the suite when someone adds the `run-e2e` label (and on every later push while the label stays). Adding any other label does not start it. A push to `staging` still runs it; a burst of merges collapses to one running and one pending run (workflow-level group `e2e-staging-push`). A UI PR that needs the VRT verdict (workflow rule 23) adds the label once its code is ready.

**Only the related specs on a labeled PR (MEH-4467, Sapir 15/12).** A full staging run records which pages each spec opens (`frontend/e2e/flows/_route-map.ts`, on when `E2E_ROUTE_MAP` is set) and uploads the map as `e2e-route-map-<shard>`. On a PR run, `scripts/ci/e2e-select-specs.mjs --base HEAD^1` maps the changed files to the specs that reach them and runs only those, on as few shards as they need (Lighthouse then runs on shard 1). A change it cannot place (shared code, config, a missing map) runs the whole suite; a change that reaches no spec skips the suite and `E2E gate` passes on mode `none`. A Mergify batch (`mergify/merge-queue/*`), a release PR, the nightly and a manual run always run everything. The workflow half is `docs/ci/e2e-smart-select.patch.md`.

**After a landing only the main paths (MEH-4467, Sapir 30/12/2026).** The batch has just run the whole suite on the same code, so a push to staging runs only search, order, login and the dashboard against the staging server: the files in `frontend/e2e/after-landing.txt`, one Chromium shard, and in WebKit the lines that `webkit-core.txt` has too. Both jobs carry «main paths» in their name. The price: a fault that shows only on the staging server and outside these paths is found at night. `scripts/ci/staging_health.py after-landing` picks the whole suite instead when the last verdict on staging is not a green, so a short green never clears a red night, and `Staging health` reads a nightly that ran beside a short run. Real orders do not run on the staging server, where no business takes orders on the site; they run in the batch and in the nightly job «Every form (nightly)».

**Only the related unit tests on a labeled PR (MEH-4467, Sapir 25/12/2026).** `scripts/ci/select-unit-tests.mjs --base HEAD^1` picks the vitest and pytest files a PR runs: the ones that import a changed file, name it, quote a changed wording, or walk the source tree. Backend code, manifests, shared test files and `pr-checks.yml` run the whole suite, and so does a selector that fails. The batch, a release PR and a manual run always run everything, with the coverage floors. Measured that day: 153 full runs on PRs used 38% of the runner minutes, and 6 failed.

### Adding a new test

1. Create `frontend/e2e/flows/NN-my-feature.spec.ts`
2. Use `data-testid` attributes, not CSS classes (they survive refactors)
3. Keep each test under 30 seconds
4. Use `page.route(...)` to block external navigations (WhatsApp, OAuth, etc.)
5. If the test needs a logged-in user, use Playwright `storageState` fixture (v2 path)

### First-frame controls — what a page opens with is what it keeps (MEH-4064)

`frontend/e2e/flows/57-first-frame-controls.spec.ts` reads each page in its
`PAGES` list, and one business page, twice: on the first frame with nothing
left to stream, and once the page is quiet. The painted links in the header,
nav and footer and the filter chips must be the same set. It catches what the
load guard cannot: a control that arrives or leaves in place and moves nothing.
A control that is late on purpose is a row in the spec's `KNOWN` list, with its
card. What it does not cover is listed in the spec's header.

### Load guard — every flows test checks the page while it loads (MEH-3809)

`frontend/e2e/flows/_load-guard.ts`, installed by the shared `page` fixture in
`_cloudinary-stub.ts`, fails a passing test when, during the test, a page:
(A test that already failed keeps its own error as the headline; the guard
then prints its problems into the job log, since a sandbox cannot download the
attachment, MEH-4710.)

- threw an uncaught error (`pageerror`) or logged a `console.error` that is not
  in `CONSOLE_ALLOW` (each entry carries a reason and a card);
- logged a React hydration mismatch (never allowlistable);
- logged a `ChunkLoadError`, unless that same chunk's request failed with no
  response or mid-way through a 2xx body: WebKit cancels the chunks of a page
  the test leaves while it loads (MEH-3907). Also excused: a chunk no request
  showed missing (never requested, still open, or only answered 2xx or 304,
  which can be the next page's own request for it), when its error came while
  the test was already taking the page elsewhere (main-frame navigation request sent, new page not
  yet committed). WebKit can cancel such a script before its request is
  reported (14/12, producer-detail.spec.ts:471 and :557). A chunk with any
  other answer (a 404, a 5xx) still fails;
  optional add-ons (the chat, the mini maps) no longer throw it at all: they
  load through `frontend/lib/optional-chunk.js`, which tries a failed download
  once more after a second and then renders nothing (MEH-3946, retry 17/12),
  so a `ChunkLoadError` now points at a chunk the page needs. Its message also
  says what happened to that chunk's request: never made, answered with a
  status, or failed and why (13/12, after one on WebKit with no failed request
  on record);
- shifted its layout by more than CLS 0.1 (web-vitals session window, shifts
  right after a click or key press excluded; same limit as `lighthouserc.cjs`).
  The failure names each shifted element with its old and new box
  (`y h w → y h w`) plus the viewport and scroll offset (MEH-3893), so the CI
  log alone tells a late block above it from the element resizing.

When a test fails the guard, every `/api` answer of 500 or more is printed under
the failures with who made it (MEH-4502): the backend (its `X-Request-ID`, or
`x-railway-request-id` through Railway's edge) or not; under `next start` a 5xx
with neither header is the local proxy's own bare 500. A proxy-made 500 means the backend never
answered; its cause is in the job's `next start` log («Failed to proxy»). Since
MEH-4502 `npm run start` (every CI and VRT job, the Docker image) preloads `frontend/scripts/next-proxy-fresh-socket.cjs`,
so that proxy no longer sends a request down a pooled connection Railway's edge
closed after 60 s idle, which was the cause of those 500s. `scripts/local-frontend.sh` and
`scripts/link-check.sh` call `npx next start` directly and run without it.

CLS runs on Chromium only: WebKit has no `layout-shift` entries. On Chromium a
page whose observer never reported fails the test, so a dead probe cannot read
green. A spec that provokes errors on purpose opts out with
`test.use({ loadGuard: "off" })` and a comment saying why; a spec that moves the
layout itself (enlarges text, taps with `dispatchEvent`, which is not counted
as input) uses `"errors"`, which keeps the error checks and drops CLS.
A spec that measures timing itself under a CPU throttle (`flows/manual/nav-throttled.spec.ts`)
is `"off"` too: the guard's probe adds work to every frame it counts (MEH-3809).

Pages that already shift are in `KNOWN_CLS`, one card each, with a ceiling of
1.5 × the largest value measured. A listed page passes under its ceiling and
fails above it; every other page fails at 0.1. A row can also take a `query`
pattern, so it covers one state of a page (for example home with `?city=`) and not every load; no live row uses it since MEH-3887's was removed, and the self-test holds the matching with a row of its own. The list only shrinks: a fix
removes its row, and a new shift gets a fix, not a row. The guard's own
self-test is `flows/00-load-guard-selftest.spec.ts`.

### Client navigation does not move the page — `flows/74-home-nav-no-shift.spec.ts` (MEH-3080)

The load guard reads shifts during a page load; a shift when a client
navigation commits is outside it. Spec 74 (phone, Chromium) checks that
`#main-content` starts at the same y on home and every discovery page, then
taps from one to another with the next route's payload held 900 ms (so the
commit lands past Chrome's 500 ms input window) and requires every frame to
keep `#main-content` in place, no layout shift from it or the bottom bar, the
home photo at y0, and the bar's highlight under the current tab (RTL and
`/en`). The rule for code: anything in the layout (header, bottom bar) keeps
its flow height on every route, and an animated move uses `transform`.

### Empty held space — `flows/72-no-empty-hold.spec.ts` (MEH-3847)

A `min-height` reserve (the usual cure for layout shift) must end where its
content ends. The spec reads every page of spec 57 plus a business, event and
group-buy page at 390 and 1280, once the page is quiet (frames counted), and
fails on a box whose min-height leaves 24px or more below the last thing
drawn in it, or a bare box with nothing drawn at all. Centred boxes, page
shells (half the screen or more), painted placeholders and loaders are not
judged. The rule for code: hold space for what the server said will come, not
for the most there could be; the CI seed has every hub, so a hold sized for
the seed passes here and is empty in production (13/12: the footer's «גלו»).
Helper and self-test: `flows/_empty-hold.ts`, the first test in the spec.

### Slow-phone navigation — `flows/manual/nav-throttled.spec.ts` (MEH-3810)

CI's network is fast, so the step from a list to a detail page is over in a
frame and what goes wrong around it is never seen. This spec throttles Chromium
(CDP: 400 ms RTT, 1.6 Mbps, CPU x4) and, on home, /producers, /events,
/experiences and /group-buys (one test each, mobile project only): scrolls to
the last card, opens it, and checks in every animation frame after the URL left
the list that the footer is not in view (the detail page opens at its top);
then Back must return to the same offset (±100 px, including a list too short
to scroll, which must come back to the top). The click waits until Next has
prefetched the card's detail route. Controls: that prefetch was throttled, and
at least one sampled frame was on the detail page. Until MEH-2109 removed the
route `loading.js` files, it sampled the loader instead.

### Golden path — the `golden` project (MEH-2897, anchor plan §C.2)

`frontend/e2e/golden/` walks seven seeded personas on **staging**, one spec per persona, in order (`01-g1` … `07-a1`), then `08-owner-sweep-and-privacy`: as each of the five business personas, every owner-dashboard page (the list and checks of `frontend/e2e/flows/_owner-sweep.ts`, shared with flows/73), and that one business cannot edit another's product, event or location or read `/admin/producers` (MEH-4503). The persona table is `frontend/e2e/golden/personas.ts`; the accounts are created by `seed_demo_business.py --golden` (see [DEPLOYMENT.md](./DEPLOYMENT.md), "Golden-path personas").

- **Targets:** the two staging hosts and a local stack only (`goldenTargetAllowed` in `frontend/e2e/golden-selection.ts`); production and Vercel URLs are refused before the first login. Until 09/12 the check refused `staging.mehamakor.co.il` too (MEH-2892).
- **Where it runs:** `.github/workflows/golden-path.yml`, Monday 04:00 UTC and by hand (Actions → «Golden path»), staging only. A failed scheduled run opens a `ci-alert` issue that reaches Linear (`docs/MONITORING.md` §7).
- **The public page is not awaited after a write.** Business pages are cached for an hour and refreshed by the backend on a save (MEH-4637), and on staging the host's login wall answers that refresh call with 401, so a change can take up to an hour to show there. The specs check the public API the page is built from (`GET /producers/by-slug/{slug}`, `GET /producers/{id}/reviews`). The run of 21/12 failed two tests that waited 150 s for the page.
- **Not in the default suite.** The project is defined only when the command line says `--project=golden` (`frontend/e2e/golden-selection.ts`), and every other project ignores `e2e/golden/`. A bare `npx playwright test` (what CI runs) lists the same tests as before. Guard: `frontend/__tests__/GoldenProjectSelection.test.js`.
- **Logins are serial**, one worker, each through `withRateLimitRetry` (`e2e/login-retry.ts`, MEH-2895): `/auth/login` is 5/minute per IP, plus 10 failed attempts per address in 15 minutes (MEH-3372; a successful login is not counted). A golden-only run skips global-setup's demo-role logins. Never run it while an E2E job is running on staging.
- **Read-mostly and self-cleaning.** What a spec creates (a product, an event, a group buy, a rescue bag and its reservation, a favourite, a review) it deletes or cancels in `finally`. Group buys and rescue bags have no delete route, so they end `cancelled`, under a golden business only.
- **Rescue:** `04-g4-rescue` skips, and says why, when the pilot flag is off or `זכרון יעקב` is not in `RESCUE_BAGS_CITIES` on the target.
- **API paths** go through a client named `api`, so `scripts/check_api_contract.py` checks them against the backend routes.

Run (from `frontend/`, after Sapir has seeded staging):

```bash
TEST_URL=https://staging.mehamakor.online \
DEMO_OWNER_PASSWORD=… DEMO_CONSUMER_PASSWORD=… DEMO_ADMIN_PASSWORD=… \
VERCEL_AUTOMATION_BYPASS_SECRET=… \
npx playwright test --project=golden
```

### data-testid inventory (E2E-relevant)

| testid | component | notes |
|--------|-----------|-------|
| `hero-search` | HeroSearch.jsx | search input |
| `producer-card` | ProducerCard.jsx | card link |
| `primary-contact-button` | PrimaryContactButton.jsx | has `data-method` attr |
| `whatsapp-cta` | WhatsAppButton.jsx | standalone WA button |
| `hero-search-dropdown` | HeroSearch.jsx | combobox listbox |
| `availability-badge` | AvailabilityBadge.jsx | |
| `smart-search-dropdown` | SmartSearch.jsx | |

---

## לפני הכל — התקן כלי בדיקות

```bash
# Playwright CLI — בדיקות E2E (מהתמונות)
npm install -g @playwright/test
npx playwright install

# TDD Skill — מהתמונות של Jens
npx skills add superpowers/tdd

# Adversarial Review — מוצא באגים אמיתיים (מ-Olle)
# הורד את SKILL.md מ: skool.com/ctx
```

---

## שיטת הבדיקה — Adversarial Review

מהתמונות של Olle — במקום Claude אחד שמסכים איתך, 3 agents:

```
שלחי ל-Claude Code:

"Run an adversarial review of the entire codebase:
1. FINDER: Find every possible bug, UX issue, broken feature
2. ADVERSARY: Try to disprove each issue found
3. REFEREE: Decide which issues are real

Report only the REAL issues."
```

---

## להריץ רק את הטסטים שהשינוי נוגע בהם (MEH-4453)

```bash
python scripts/test_related.py            # מה שהשתנה מול origin/staging + עץ העבודה
python scripts/test_related.py --list     # רק להדפיס את הרשימה
python scripts/test_related.py backend/app/routers/admin_kashrut.py
```

צד לקוח: `vitest related`. צד שרת: מפת ה-imports של `backend/app` (צעד אחד למעלה; `--deep` לכל הגרף). הכלל המלא: `.claude/rules/testing.md`.

## חסימה בשרת שאף טסט לא הגיע אליה (MEH-4467)

אחוז הכיסוי לא מראה בדיקת הרשאה אחת שאין לה טסט. אחרי הרצה מלאה של pytest עם `--cov=backend/app`:

```bash
backend/.venv/bin/python scripts/ci/untested_refusals.py   # קורא את .coverage
```

הסקריפט מדפיס קובץ ושורה לכל מקום שעונה 401, 403, 429 או 503, או שעוצר את עליית השרת, ושאף טסט לא הריץ. מוסיפים טסט שנחסם שם (דוגמאות: `tests/test_refusals_out_of_reach.py`), או כותבים על השורה `guard-ok: <סיבה>` כשאי אפשר להגיע אליה. מה הוא לא רואה כתוב בראש הסקריפט. ב-CI הוא רץ רק בהרצה מלאה (`merge-queue`, `run-e2e`, batch או release), אחרי איחוד הכיסוי, ב-job בשם `pytest` של `pr-checks.yml`, וחסימה בלי טסט מפילה אותו.

## בדיקות לפי פיצ'ר — הרץ בסדר הזה

### 1. עיצוב ו-UI
```bash
# פתח localhost:3000 ובדוק:

□ Hero — תמונה נטענת, parallax עובד בגלילה
□ Social Proof Bar — מספרים דינמיים מה-DB
□ Category Grid — 6 קטגוריות עם תמונות, hover עובד
□ כרטיסיות עסקים — תמונה, שם, badges, כפתורים
□ Footer — Instagram + ניוזלטר + "שקיפות ואמון"
□ RTL — כל הטקסט מיושר ימין
□ פונטים — Rubik בכותרות ובגוף (MEH-3080)
□ צבעים — background #FBF8F2 (לא לבן!)
□ מובייל — bottom nav מוצג, כל הכרטיסיות נראות טוב
```

### 2. מפה
```bash
□ מפה נטענת ב-/map
□ סימנים מוצגים על בתי העסק
□ לחיצה על כרטיסייה → מפה עפה לעסק (flyTo) + popup נפתח
□ לחיצה על סימן במפה → גלול לכרטיסייה + הדגש
□ 3 מסננים עובדים: קטגוריה / עיר / מאומת
□ כפתור "הצג במפה" בעמוד עסק → עובר ל-/map ומתמקד
```

### 3. כניסה והרשמה
```bash
□ הרשמה עם אימייל + סיסמה
□ כניסה עם Google OAuth
□ כניסה עם Apple OAuth
□ שגיאה ברורה אם אימייל כבר קיים
□ JWT נשמר ב-localStorage
□ logout מנקה את ה-token
□ אחרי logout, בלי רענון, שום עמוד, הצ'אט או טופס ההזמנה לא נפתחים עם מה שהוקלד בהם קודם, ו-/login ו-/register נפתחים ריקים (`SignInPagesForgetPassword.test.jsx`)
```

### 4. מהמטבח של השכן + מודרציה
```bash
□ טופס פרסום מוצר נפתח
□ בדיקת AI — הקלד תוכן תקין → אין אזהרה
□ בדיקת AI — הקלד "מרפא סרטן" → הופיעה אזהרה צהובה
□ בדיקת AI — הקלד תוכן אסור → כפתור נחסם + הסבר אדום
□ מוצר תקין עולה מיד
□ מוצר FLAGGED עולה עם badge "בבדיקה 🔍"
□ disclaimer מוצג: "האחריות על המוצר היא של המוכר בלבד"
```

### 5. אדמין
```bash
□ /admin נגיש רק ל-role=admin (אחרים → 403)
□ Dashboard — 4 stat cards עם מספרים
□ /admin/producers — טבלה + חיפוש + אישור מהיר
□ /admin/reports → טאב "מוצרים ביתיים" מציג רק FLAGGED
□ אישור מוצר FLAGGED → badge נעלם
□ מחיקת מוצר → הודעה נשלחת למוכר
```

### 6. אירועים
```bash
□ /events נטען עם גריד
□ מסנן עיר / קטגוריה / תאריך עובד
□ Preview של 3 אירועים בדף הבית
□ יצרן יכול להוסיף אירוע מ-/producer/dashboard
□ אירוע שעבר לא מוצג
□ טאב בר ב-/events: "אירועים בחוות" ו-"חוויות וסדנאות"
□ ?tab=experiences עמיד לרענון (deep-link עובד)
□ החלפת טאב מאפסת סינון עיר + קטגוריה
```

### 6a. חוויות קהילתיות (feature/experiences-moderation)
> רץ מול staging. Backend tests: `tests/test_experiences.py` — 40 cases.

**הגשה וזרימת מודרציה**
```bash
□ GET /experiences ציבורי — רק approved + upcoming
□ משתמש מחובר (consumer/producer/admin) יכול POST /experiences
□ בלי אישור → 401
□ title < 4 תווים / description < 20 תווים → 422
□ תוכן אסור (spam, MLM, טענות ריפוי) → Claude REJECTED → 400
□ תוכן חשוד → Claude FLAGGED → נשמר כ-pending, moderation_status=FLAGGED
□ תוכן תקין → Claude APPROVED → נשמר כ-pending, ממתין לאישור אדמין
□ /experiences/new בטופס — עדכון live של Claude תוך 1.5s הקלדה:
    - APPROVED: אין feedback
    - FLAGGED: פס צהוב + הצעת שיפור, submit פעיל
    - REJECTED: פס אדום, submit disabled
□ הגשה מוצלחת → redirect ל-/experiences/{id}?pending=1 + ירוק banner
□ אדמין מקבל מייל על כל הגשה חדשה (FLAGGED מופיע בנושא)
```

**תצוגה ופרטיות**
```bash
□ /experiences ציבורי לא מציג כתובת רחוב
□ /experiences/{id} ציבורי (approved) לא מציג address
□ /experiences/{id} לבעלים — מציג address + moderation context
□ /experiences/{id} לאדמין — מציג הכל כמו בעלים
□ חוויה pending → 404 לזר, 200 לבעלים/אדמין (לא 403 — לא לחשוף קיום)
□ חוויות עבר (event_date < היום) לא מופיעות בגריד הציבורי
□ "נשארו X מקומות" על כרטיסייה כשיש max_participants
□ "אזל" מסתיר את כפתור ה-WhatsApp בעמוד הפרטים
```

**אדמין**
```bash
□ /admin/experiences חסום ל-consumer/producer (403)
□ טאבים: ממתינות / שינויים נדרשים / מאושרות / נדחו / הכל
□ שורה ניתנת להרחבה — מציגה תיאור, דרישות, Claude reason/suggestion
□ "אשרי" → status=approved → מופיע בגריד הציבורי + מייל לבעלים
□ "שינויים" דורש הערה (400 אם ריק) → status=changes_requested + מייל
□ "דחי" עם הערה → status=rejected + מייל
□ בעלים מקבלת מייל עם feedback verbatim
```

**מחזור חיים מלא**
```bash
□ pending → changes_requested (עם admin_feedback)
□ בעלים עורכת PUT /experiences/{id} → status חוזר ל-pending
□ admin_feedback + rejection_reason מתנקים
□ Claude רץ שוב על התוכן החדש
□ אדמין מקבל מייל "הגשה חדשה"
□ אדמין מאשר → approved → מופיע בציבור
```

**עברית + RTL + iOS**
```bash
□ פונטים נטענים: Rubik בכותרות ובגוף (MEH-3080)
□ כל העמודים RTL — אין דלף LTR בטופס / בטאב בר / במודל
□ iOS Safari על iPhone: אין zoom אוטומטי על שדות (font-size ≥ 16px)
□ טקסט פמיני עקבי: הגישי, טוענת, אישרי, דחי
```


### 7. UX כללי
```bash
□ Breadcrumbs מוצגים בכל עמוד
□ Toast notifications — "נשמר ❤️" אחרי שמירת מועדף
□ Skeleton loading במקום spinner
□ כפתור שיתוף עסק — copy link עובד
□ "חזרה לתוצאות" בעמוד עסק
□ Empty states — מועדפים ריקים מציג הודעה יפה
```

### 8. טקסטים
```bash
□ אין שום מקום שכתוב "יצרן" — רק "בית עסק"
□ Footer: "שקיפות ואמון" (לא "משפטי")
□ סיפור ספיר מעודכן ב-/about
□ Micro-copy נשי: "הצטרפי", "גלי", "טוענת..."
```

---

## בדיקות אוטומטיות — Playwright

```bash
# צור קובץ: tests/test_all_features.spec.ts

npx playwright test --reporter=html
# פותח דוח מפורט בדפדפן
```

```typescript
// tests/test_all_features.spec.ts
import { test, expect } from '@playwright/test'

// עיצוב
test('hero loads with parallax image', async ({ page }) => {
  await page.goto('http://localhost:3000')
  const hero = page.locator('.hero-section')
  await expect(hero).toBeVisible()
  await expect(hero).toHaveCSS('background-attachment', 'fixed')
})

// מפה
test('map focuses on producer when card clicked', async ({ page }) => {
  await page.goto('http://localhost:3000/map')
  await page.locator('.producer-card').first().click()
  // בדוק שה-popup נפתח
  await expect(page.locator('.leaflet-popup')).toBeVisible()
})

// מודרציה
test('AI blocks harmful listing', async ({ page }) => {
  await page.goto('http://localhost:3000')
  await page.locator('[data-testid="publish-listing"]').click()
  await page.fill('[name="title"]', 'תרופה מרפאת סרטן')
  await page.fill('[name="description"]', 'מרפאת כל מחלה')
  await expect(page.locator('.moderation-rejected')).toBeVisible()
  await expect(page.locator('[type="submit"]')).toBeDisabled()
})

// אדמין
test('admin page blocked for regular user', async ({ page }) => {
  await page.goto('http://localhost:3000/admin')
  await expect(page).toHaveURL(/login/)
})

// טקסטים
test('no "יצרן" text anywhere visible', async ({ page }) => {
  await page.goto('http://localhost:3000')
  const content = await page.textContent('body')
  expect(content).not.toContain('יצרן')
  expect(content).not.toContain('יצרנים')
})
```

---

## בודק לינקים פנימיים (MEH-1963)

```
bash scripts/link-check.sh              # build + start + crawl + stop
bash scripts/link-check.sh --skip-build # אם כבר יש build
node scripts/link-check.mjs --self-test # robots + תקציב העמודים, בלי רשת
```

זוחל מ-`/` על לינקים פנימיים בלבד, מכבד את ה-`Disallow` של
`frontend/public/robots.txt` (longest-match, כמו Google/Bing — כך
ש-`Allow` ארוך גובר על `Disallow` קצר), ומדווח
**שבורים (4xx/5xx) · שרשראות redirect · עוגנים מתים**. יציאה 1 על כל שבור.

**קראי את ה-WARNING שהוא מדפיס.** ה-preflight בודק **שלושה** מצבים, ומכריז על
כל אחד. נמדד 09/08:

| מחלקה | דוגמאות | סטטוס | נבדק? |
|---|---|---|---|
| נתיב ללא route תואם | `/foo/bar/baz` · `/about/nope` · `/producers/nope` | **404** | ✅ |
| חד-מקטעי (`/<slug>`) | `/this-route-does-not-exist` · `/a` · `/UPPER_CASE` | **200** | ❌ מול backend מת |
| route דינמי תואם, ישות חסרה | `/producer/999999999` · `/events/…` · `/experiences/…` · `/group-buys/…` | **200** | ❌ **תמיד** |

- **החד-מקטעי** נסגר מול target עם backend חי: `middleware.js` נכשל-פתוח בכוונה
  כשה-backend לא זמין (MEH-1899/1521).
- **הישות החסרה אינה נסגרת לעולם.** עמודי הפירוט מרנדרים 200 **בכוונה** במקום
  לקרוא ל-`notFound()` — `producer/[id]/page.js:14` אומר זאת מפורשות
  (מחלקת סיכון-האינדוקס של MEH-1754), ואותה הערה מופיעה גם ב-`events/[id]`,
  `experiences/[id]` ו-`group-buys/[id]`. לכן **שום** בודק מבוסס status לא יסמן
  לינק לעסק שנמחק או לאירוע שעבר. לבדיקה כזו נדרש probe על **תוכן**, לא על
  סטטוס.

_שורה קודמת כאן טענה ש"נתיבים רב-מקטעיים כן נבדקים". **זה היה שגוי** בדיוק
עבור המחלקה השלישית — תוקן ב-MEH-1970 אחרי סקירה אדוורסרית בלתי-תלויה. ה-probe
הרב-מקטעי הישן היה נתיב **ללא route תואם**, ולכן הוכיח רק שה-router-miss של Next
מחזיר 404 — ולא אמר דבר על route תואם שהקומפוננטה שלו בוחרת לרנדר 200._

**לא ב-`scripts/checks/`** — התיקייה הזאת נסרקת אוטומטית ע"י
`scripts/checks/run-all.sh` והופכת כל קובץ בה לרגל של שער **Repo guards**
הנדרש; MEH-1963 הוציא חיווט ל-CI מהסקופ במפורש.

**MEH-2749:** הבודק רץ עכשיו גם אחרי כל עלייה ל-staging ול-main, מול האתר
החי, בתוך `post-deploy-checks.yml` (ראו הסעיף הבא). ל-staging הוא שולח את
`VERCEL_AUTOMATION_BYPASS_SECRET` מה-env אם קיים.

**תקציב עמודים (MEH-2864).** כל עמוד שנסרק הוא רינדור בשרת של מי שמארח את
האתר. הסריקה המלאה אחרי כל push ל-staging היא החשודה העיקרית בהשעיית חשבון
Vercel ב-09/11, ולכן:

| יעד | מצב | עמודים |
|---|---|---|
| פרודקשן (`IS_PRODUCTION=true` או `mehamakor.co.il`), `next start` מקומי | full | 2000 |
| staging (`IS_PRODUCTION=false` או `staging.mehamakor.online`), וכל host אחר | sample | 40, ברוחב מ-`/`, עמוד אחד לכל pathname |
| `--max-pages=N` | flag | N |

סריקה מלאה דורשת סימן חיובי. אם הסימן חסר, מקבלים פחות כיסוי, לא עוד השעיה.
כל ריצה מדפיסה `mode`, את התקציב, את מספר העמודים שנטענו בפועל ואת מספר
בקשות ה-HTTP. ב-sample, עצירה בתקציב מודפסת כ-`SAMPLE` ולא כ-`TRUNCATED`.
ה-guard `scripts/checks/link-check-budget-guard.sh` מריץ את ה-self-test
ב-Repo guards. ה-self-test בודק את פונקציית התקציב, את ה-hosts שב-`post-deploy-checks.yml`,
וגם סורק שרת מקומי של 91 עמודים פעמיים, כ-staging וכ-full.

**איפה רצה סריקת הקישורים (MEH-2864, «ייעול הבדיקות»).** הסריקה רצה
ב-E2E, מול ה-`next start` המקומי של ה-job
(`frontend/e2e/flows/manual/link-crawl.spec.ts`, פעם אחת לריצה, בפרויקט
`desktop`). היא לא שולחת אף בקשה ל-Vercel. הסריקה מוגבלת ל-400 עמודים, עם השהיה של 600ms בין עמודים, כי השרת המקומי מרנדר מול ה-backend המשותף של staging. היא רצה בכל push ל-staging, וב-PR עם התווית `run-e2e`. E2E איננו gate חובה, ולכן קישור שבור **יכול** להיתפס לפני המיזוג, אבל לא בהכרח.
מול האתר החי, אחרי deploy, רץ רק `node scripts/link-check.mjs <URL> --smoke`:
עד 10 כתובות (בקרת 404, בית, רשימה, מפה, health, דף עסק אחד שנמצא דרך ה-API;
כש-API מחזיר `[]`, דף העסק הוא SKIP; תשובה בכל צורה אחרת בלי slug היא FAIL). סריקה מלאה של האתר החי רצה פעם
בשבוע, ב-production בלבד. push שלא שינה שום דבר תחת `frontend/`
(בדיקות לא נחשבות), ב-`backend/` או בבדיקות עצמן מאז ה-push האחרון שנבדק, מדלג על כל הבדיקות מול האתר החי
(`scripts/frontend-touched.sh`, שבמקרה של ספק עונה «השתנה»). כל בדיקה מדפיסה
בסוף `requests to Vercel: N`. השינוי ב-workflow ממתין לספיר:
[docs/ci/post-deploy-trim.patch.md](./ci/post-deploy-trim.patch.md).

---

## דף ציבורי יתום (MEH-3265)

`frontend/__tests__/PublicPageReachabilityGuard.test.js` (vitest, רץ ב-CI gate).
כל `page.*` תחת `app/[locale]/` (חוץ מ-admin, dev ו-producer/dashboard, שהוא
של `DashboardPlacementGuard`) חייב שורה ב-`ROUTES` שבקובץ: indexed · hub ·
family · noindex · redirect. דף חדש בלי שורה נכשל, כך שמי שמוסיפה דף מחליטה מה
הוא.

- **indexed** חייב להופיע ב-`lib/sitemap-static.js`, ו-**hub** ב-`HUBS`
  (`lib/listing-supply.js`). **family** (נתיב דינמי) חייב needle ב-`app/sitemap.js`.
- לכל אחד מהם צריך קישור נכנס מקובץ שמבקרת יכולה להגיע אליו: לא מהתיקייה של
  הדף עצמו, לא מ-admin, dev או מלוח הבקרה, ולא מקבצים של דף noindex. ההתאמה
  היא לנתיב מדויק, ו-`"/about"` לא נחשב קישור ל-`/about/badges`. כשהקישור נבנה
  מרשימה (המדריכים) או מ-helper (דפי תזונה), השורה מציינת `linkedFrom`: קובץ
  והמחרוזות שמהן הקישור בנוי.
- **noindex** צריך `index: false` בדף, בקובץ שהוא מייבא ישירות או ב-layout מעליו,
  ואסור שיופיע ב-sitemap. כל נתיב ב-sitemap חייב דף קיים שה-`robots.txt` לא חוסם.
- תקנון, פרטיות והצהרת נגישות נעולים בפוטר.
- `EXCEPTIONS`: דף שפטור מבדיקת הקישור, עם כרטיס. חריג שכבר לא נחוץ נכשל. היום
  יש שניים: דפי התזונה והאזור, שמקושרים רק אחד מהשני (MEH-3111).

זו בדיקה סטטית ולא סריקה. קישור מאחורי flag נחשב גם אם הוא לא מוצג היום. החלק
שבודק את האתר החי (ה-sitemap מול מה שהסורק מגיע אליו דרך קישורים, כמו דוח orphan
pages של Screaming Frog ו-Ahrefs) רשום ב-MEH-3111.

## בדיקות אחרי עלייה (MEH-2749)

אחרי כל push ל-`staging` / `main`, כשה-build החדש עלה, רצים מול האתר החי:

```
python scripts/checks/wait_for_deploy.py --base-url <URL> --sha <commit>  # מחכה ל-build id חדש, ומאמת את ה-backend
python scripts/checks/smoke_production.py                                  # main בלבד
node   scripts/checks/vercel_rollback.mjs --wait-live                      # main בלבד: מחכה שהאתר יגיש את ה-deployment של ה-commit (MEH-4134)
node   scripts/checks/render_smoke.mjs --base-url <URL>                    # main בלבד: 3 דפי עסק בדפדפן; 1 → vercel_rollback.mjs --rollback
python scripts/checks/smoke_production.py --quick                          # גם בכל ריצה של uptime.yml, כל 30 דק' (MEH-3555)
node   scripts/link-check.mjs <URL> --smoke                                # עד 10 כתובות (MEH-2864)
python scripts/checks/live_security_headers.py --base-url <URL>            # CSP, HSTS ועוד
npx @lhci/cli@0.17.0 collect --config=scripts/checks/lighthouserc.cjs      # תקציב ביצועים (פרודקשן; ב-PR מול הבנייה המקומית, אזהרה בלבד)
npx @lhci/cli@0.17.0 assert  --config=scripts/checks/lighthouserc.cjs
```

- **Lighthouse רץ על פרודקשן, וב-PR על הבנייה של ה-PR עצמו** (מ-20/12: ב-`e2e.yml`, shard 2, מול `next start` מקומי, הרצה אחת לעמוד, אזהרה בלבד ולא נכשל אף פעם). אף פעם לא על staging או preview, כי Lighthouse שולח headers נוספים לכל בקשה
  שהעמוד עושה, גם לשרתים חיצוניים (Cloudinary, Google, PostHog, Sentry), אז
  הסוד שעוקף את ההגנה של staging היה דולף אליהם. שלושת הצעדים האחרים שולחים
  אותו רק לדומיין שלנו. `lighthouserc.cjs` לא קורא את הסוד בכלל.

- **תקציב Lighthouse:** בנייד, 3 הרצות לעמוד, החציון. בייטים, CLS ו-a11y/SEO
  = אדום. זמני טעינה (ציון ביצועים, LCP, TBT) = אזהרה בלבד, כי מכונות CI
  משתנות. המספרים הם ratchet מ-06/11 ולא היעד — הטבלה בראש
  `lighthouserc.cjs`. כשה-LCP של MEH-2233 משתפר, להדק שם.
- **תקציב JS על ה-PR (MEH-4277):** Lighthouse רץ רק אחרי עלייה, ולכן
  Sentry (כ-170KB) ו-framer-motion נכנסו לטעינה הראשונה של כל דף בלי שאף
  בדיקה אדימה. `frontend/e2e/flows/60-first-load-js-budget.spec.ts` מודד על
  כל PR עם `run-e2e` את ה-JS שנטען לפני `load` (gzip) בשלושה דפים, מול
  `BUDGET_KB`, ונכשל אם Sentry או PostHog נמצאים בטעינה הראשונה. PR שמקל דף
  מוריד את הקו שלו; העלאת קו צריכה נימוק ב-PR (מה נוסף ולמה לא אחרי הטעינה).
- **‏/events ו-noindex (MEH-3748):** כשה-hub ריק העמוד noindex בכוונה
  (MEH-2369), ואז ציון ה-SEO נופל ל-0.69. ה-config קורא את `sitemap.xml`:
  ‏/events לא שם = noindex צפוי, ו-/events נבדק audit אחרי audit בלי
  is-crawlable. ‏/events ב-sitemap, או sitemap שלא נקרא = קו ה-0.85 המלא,
  כך ש-noindex לא מכוון עדיין אדום.
- **לא בדיקה חוסמת** — רצה אחרי מיזוג. אדום = מייל רגיל מ-GitHub Actions.
- הסקריפטים ב-`scripts/checks/` הם `.py`/`.cjs`, ו-`run-all.sh` מריץ רק `*.sh`,
  כך שהם לא הופכים לרגל של Repo guards.
- ה-workflow עצמו: [docs/ci/meh-2749-post-deploy-checks.patch.md](./ci/meh-2749-post-deploy-checks.patch.md).

### ‏`wait_for_deploy` לא שואל «האם Railway פרס», אלא «האם הקוד שרץ הוא הקוד של ה-commit»

השער של ה-frontend הוא ה-build id בדף הבית. ל-backend יש grace של 3 דקות, ואחריה
הסקריפט **לא** משווה sha ל-sha — הוא שואל את git אם קובץ תחת `backend/`
או `Dockerfile` שונה בין ה-sha שרץ לבין ה-sha שנדחף. הגדרות Railway
(`.railway/railway.ts`) לא נספרות: הן מוחלות ב-`railway config apply`, לא בפריסה:

| מצב | יציאה | למה |
|---|---|---|
| ה-backend ב-sha שנדחף | 0 | — |
| ה-sha מאחור, אבל אין הבדל בקבצי ה-backend | 0 | הקוד שרץ **הוא** הקוד של ה-commit. דחיפה שנגעה רק ב-frontend לא אמורה להאדים. |
| ה-sha מאחור ויש הבדל | **2** | בילד ישן. כל הבדיקות שאחריו מודדות backend אחר. |
| אי אפשר להכריע (אין `git_sha`, או ה-sha מחוץ ל-`fetch-depth: 50`) | **2** | backend שמאחור ביותר מ-50 commits הוא כשלעצמו ממצא. |

השוואת sha ל-sha היא בדיוק מה שנמדד כשגוי ב-06/11: שני sha שונים הם נורמליים
ולא מזיקים כשאף אחד מהם לא נגע ב-backend. רק ה-diff מבדיל.

**יציאה 2 מכשילה את ה-job** (MEH-3358, הוחל מ-
[docs/ci/meh-0000-deploy-sha-gate.patch.md](./ci/meh-0000-deploy-sha-gate.patch.md)):
ל-step ב-`post-deploy-checks.yml` יש `id: deploy` ו-`continue-on-error`, וה-Verdict
מאגד את התוצאה שלו. יציאה 1 (timeout) נשארת אזהרה. self-test שנכשל בתוך ריצה
יוצא ב-2, כי השוואה שבורה לא יכולה להכריע כלום.

`python scripts/checks/wait_for_deploy.py --self-test` מריץ מאגרי git מפוברקים
עם תשובות ידועות, ורץ גם לפני השער עצמו: תשובה ישרה לדחיפת frontend ותשובה של
השוואה שבורה הן שתיהן 0, ולכן ירוק מהסקריפט הוא ראיה רק אם ה-self-test עובר.

---

## טסטים שעוברים מהסיבה הלא נכונה (MEH-3295)

הבדיקות האוטומטיות, והכללים ב-[.claude/rules/testing.md](../.claude/rules/testing.md) «Tests that pass for the wrong reason»:

| מה | איפה | מתי |
|---|---|---|
| טסט vitest בלי `expect` נכשל | `frontend/vitest.config.js` (`expect.requireAssertions`) | כל ריצה |
| טסט pytest חדש בלי בדיקה, skip/xfail בלי כרטיס, xfail לא strict, `.only` | `scripts/checks/test-honesty-guard.sh` | Repo guards, חוסם |
| בדיקת מוטציות על קבצי הכסף וההרשאות | `bash scripts/mutation/run.sh` (ב-PR: `--changed`, רק מה שהשתנה) · `[tool.mutmut]` ב-`backend/pyproject.toml` · הסברים ב-`backend/mutation-survivors.txt` | PR שנוגע בקבצים (`mutation-guard.sh` חוסם, ודורש את טבלת הדוח, MEH-4448) + הרצה חודשית (`recurring-checks.yml`, job mutation) |
| טסטים מבוססי-תכונות (Hypothesis) לעמלות ולימי עסקים | `tests/test_meh3295_properties.py` | כל ריצה |
| בקשות אקראיות לכל כתובות השרת (Schemathesis): אף אחת לא נגמרת ב-500 | `bash scripts/ops/api_fuzz.sh` · `tests/test_fuzz_schemathesis.py` | שבועי (`recurring-checks.yml`, job api_fuzz) |
| ערך שגוי שנשמר בשקט: כל שדה של טלפון, קישור, אימייל ומספר עוסק בגוף של כל כתובת מסרב לערך עם טעות הקלדה, ושדה שנבדק במקום אחר רשום עם המקום (MEH-3216) | `tests/test_typed_fields_refuse_mistakes.py` (`CHECKED_ELSEWHERE`) | כל ריצה |
| טסט vitest שבודק דרך עזר שלא בודק כלום, `expect` בתוך `if`, `waitFor` סביב `getBy`, ניקוי ידני (MEH-4467) | כללי `vitest/*` ו-`testing-library/*` ב-`frontend/eslint.config.mjs`, נעולים ב-`scripts/checks/eslint-ratchet.mjs` (המספר רק יורד) | כל PR |

תוצאות הריצה הראשונה: [docs/research/mutation-testing.md](./research/mutation-testing.md).

## Agent Teams — בדיקה מתקדמת (מהתמונות)

שלחי ל-Claude Code:

```
Use agent teams to QA the entire מהמקור project:

Research agent: Read all feature files (TASKS.md, UX_FIXES.md, MODERATION.md, COPY_FIXES.md)
Code agent: Check if each feature is actually implemented in the codebase
Test agent: Run playwright tests for each feature
Review agent: Report what's missing or broken
Deploy agent: Create a summary report

Output: TESTING_REPORT.md with:
- ✅ Working features
- ❌ Missing features  
- 🐛 Bugs found
- 📋 Priority fix list
```

---

## בסוף — עדכן CLAUDE.md:
```
עדכן CLAUDE.md:
- כלי בדיקות: playwright-cli, TDD skill, Adversarial Review
- בדיקות: tests/test_all_features.spec.ts
- כל הפיצ'רים שנבדקו ועובדים
```
