import { test, expect, type Locator, type Page } from "./_cloudinary-stub";
import { pickProducer, detailPath, type FeedProducer } from "./_producer-fixture";
import { hydrated } from "./_hydrated";

/**
 * Spec:     31-favorites-journey-d
 * Purpose:  MEH-215 journey D — saving a business to favourites, seeing it on
 *           /favorites, removing it, and the GUEST hand-off. Converts the
 *           card's manual D1–D3 checklist into assertions (ruling ספיר
 *           08/08/2026: manual QA becomes CC's, as Playwright specs).
 *           **Chunk D of 4.**
 * Does NOT: cover journey A (flows/29, merged), C (flows/30, merged), or B
 *           (Google OAuth — BLOCKED on a convention decision, see below).
 *           The move of a guest's saves into the account (D3c) is
 *           `covered-by-stub`: it proves nothing about obtaining a session
 *           (§stub boundary below).
 * Touches:  GET/POST/DELETE /api/users/me/favorites*, GET /api/auth/me — all
 *           intercepted, none reached. The producer FEED is real
 *           (`pickProducer` → GET /api/producers), so the cards under test are
 *           real rows. No storageState fixture and no DEMO_* secret, so this
 *           runs on the default CI target — same posture as chunks A and C.
 * Related:  components/FavoriteButton.jsx (detail surface),
 *           components/CardHeart.jsx (card surface),
 *           lib/favorites-cache.js (the SHARED cache both subscribe to),
 *           lib/guest-favorites.js + lib/guest-favorites-merge.js (a guest's
 *           saves in the browser, and their move to the account),
 *           app/[locale]/favorites/FavoritesClient.jsx.
 * History:  MEH-215 (creation, chunk D). MEH-4785 (a guest saves without an
 *           account; D3 rewritten).
 *
 * ── D3: a guest's heart saves in the browser (MEH-4785) ─────────────────────
 *
 * The card's D3 said: logged out → tap → /login → back, saved. MEH-1334
 * replaced the redirect with a sign-in prompt, and MEH-4785 removed the wall:
 * both hearts (CardHeart, FavoriteButton) keep a guest's businesses in
 * localStorage, /favorites lists them, and signing in moves them to the
 * account. The sign-in prompt stays for a browser that keeps nothing; that
 * case is in __tests__/GuestFavorites.test.jsx and flows/36.
 *
 * ── Stub boundary (ORDERS §1.5) ─────────────────────────────────────────────
 *
 * Every authenticated test below is signed in by STUB: a token written to
 * localStorage plus a mocked `/auth/me`. That is `covered-by-stub` — it
 * proves the favourites surfaces behave correctly GIVEN a session, and proves
 * nothing about obtaining one (chunk C owns that). D3c signs in the same way:
 * the token is written between two loads of the same browser.
 *
 * ── Every D checkbox gets a verdict. Nothing is silently dropped ────────────
 *
 *  D1  ❤️ on a business saves it            covered (stubbed backend)
 *  D1  icon reflects the saved state        covered — AND asserted after the
 *                                           response settles, not on the
 *                                           optimistic paint (see D1)
 *  D1  it appears on /favorites             covered — the SECOND subscriber,
 *                                           required because the cache is
 *                                           shared (MEH-1325)
 *  D1  a failed save does not stick         covered — the discriminating case;
 *                                           without it a dead backend passes D1
 *  D2  removing it from /favorites          covered (stubbed backend)
 *  D2  the list empties                     covered (MEH-2034). Was PARTIAL:
 *                                           the live list did NOT empty —
 *                                           measured count 1 after the DELETE
 *                                           resolved, because FavoritesClient
 *                                           held its rows in local state and
 *                                           never subscribed to the shared
 *                                           cache. Fixed under MEH-2034; the
 *                                           count is now asserted live AND
 *                                           after a reload (removal persists).
 *  D3  guest tap → saved in the browser     covered, BOTH surfaces, after a
 *                                           reload, with zero account calls
 *  D3  /favorites lists a guest's saves     covered (real GET per business)
 *  D3  after signing in it is saved         covered (stubbed backend), D3c
 *
 * ── On mocking, because this directory's CLAUDE.md says "no mocks" ──────────
 * Same reasoning as flows/28, /29 and /30, not a new exception: what is under
 * test is the FRONTEND's response to a fixed backend contract. One difference
 * worth naming — the favourites mock here is STATEFUL (a POST mutates the set
 * a later GET returns). A stateless mock would have made /favorites echo a
 * fixture rather than the save under test, i.e. green whether or not the POST
 * ever carried the right id. That is the "green with two causes" shape this
 * repo keeps paying for.
 */

/** Fixtures, not credentials — spelled `example-*` for secrets-scan-guard.sh. */
const STUB_TOKEN = "example-journey-d-token";
const STUB_USER_ID = "00000000-0000-0000-0000-0000000000d1";

/** Locked copy. Literals on purpose — reading these out of `messages/he.json`
 *  and comparing against a render OF that file is green whether the copy is
 *  right or wrong. Same call flows/29 and /30 made. */

/**
 * The detail heart, located in a way that survives BOTH things that vary.
 *
 * 1. The accessible name FLIPS on save — `label = favorited ? remove_aria :
 *    add_aria` (FavoriteButton.jsx:165). A locator pinned to "הוסיפו למועדפים"
 *    stops matching the moment the click succeeds, so the post-click assertion
 *    would fail against a CORRECT app. Matching either name keeps one stable
 *    handle across the toggle.
 * 2. There are three mounts and which one is VISIBLE depends on the viewport:
 *    ProducerHeader's `variant="quiet"` lives in `hidden lg:flex`
 *    (ProducerHeader.jsx:315) so it does not render on the `mobile` project at
 *    all, while ImageGallery mounts one for each breakpoint. Filtering to the
 *    visible element is what lets this spec run on both projects instead of
 *    being desktop-only — the alternative (a project skip) would drop the
 *    PRIMARY surface.
 *
 * `aria-label` overrides the visible text, so the variant's own label
 * ("שמירה" / "שמרו") is irrelevant here.
 */
const FAV_ARIA = /הוסיפו למועדפים|הסירו מהמועדפים/;

function favHeart(page: Page) {
  return page.getByRole("button", { name: FAV_ARIA }).filter({ visible: true }).first();
}

/**
 * MEH-4711: the detail heart, once a tap on it can save. The heart is server
 * HTML, so a tap before React owns it does nothing, and a tap before the page
 * knows who is signed in opens the sign-in modal; both sent no POST (WebKit,
 * run 51142917784, 22/12). The account button carrying her name is drawn from
 * the same `user` the heart reads (on a phone it is in the page and hidden by
 * CSS, so this waits for it to exist, not to show). The favourites request is not that signal:
 * auth-context sends it before `user` is set.
 */
async function heartCanSave(page: Page, heart: Locator) {
  await hydrated(heart, "the business page's heart");
  await expect(
    page.getByRole("button", { name: "תפריט של יעל", includeHidden: true }).first(),
    "the page never learned who is signed in",
  ).toBeAttached();
}

type FavCall = { method: string; id: string | null };

type FavStore = {
  /** Server-side truth the mock maintains, so a GET reflects the POST. */
  ids: Set<string>;
  /** Only favourites-list / favourite-mutation calls. Alerts are excluded. */
  calls: FavCall[];
  /** Flip to make the next POST fail — the D1 revert case. */
  failPost: boolean;
  /** The row the /favorites PAGE renders (needs the nested producer). */
  producer: FeedProducer | null;
};

function newStore(producer: FeedProducer | null = null): FavStore {
  return { ids: new Set(), calls: [], failPost: false, producer };
}

/**
 * A signed-in session, by stub. `auth-context.js:61` reads the token from
 * localStorage on boot, so it must be written BEFORE the first navigation —
 * `addInitScript` runs on every document, including client-side navigations.
 */
async function stubSignedIn(page: Page) {
  // MEH-2531: the stub token is not a session the backend knows. An /api call
  // this spec does NOT stub (the detail page's GET /events?producer_id=…) would
  // carry it to the real backend, whose optional-auth routes answer an invalid
  // Bearer with 401 (get_current_user_optional, MEH-1627) → /auth/refresh 401 →
  // `auth:expired` → signed out mid-test, so the heart opens the login modal
  // and no POST is ever sent. Timing-dependent: red 3/4 at 3 workers, green
  // serially. Strip it so those calls reach the backend as a real anonymous
  // visitor. Registered FIRST on purpose — a later page.route() wins, so the
  // /auth/me and favourites stubs below still take precedence.
  await page.route("**/api/**", (route) => {
    const headers = { ...route.request().headers() };
    if (headers.authorization === `Bearer ${STUB_TOKEN}`) delete headers.authorization;
    return route.continue({ headers });
  });
  await page.addInitScript((token) => {
    window.localStorage.setItem("token", token);
  }, STUB_TOKEN);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: STUB_USER_ID,
        email: "journey-d@example.com",
        name: "יעל",
        role: "user",
        city: null,
      }),
    }),
  );
  // MEH-2600: /favorites also loads saved recipes / events / experiences
  // (MEH-2560) and the hearts load /users/me/saved/ids (MEH-2558). Both
  // require auth, so stripped of the stub token above they answer 401 → the
  // same `auth:expired` sign-out MEH-2531 describes, and /favorites lands on
  // /login. Nothing here is under test, so answer them empty.
  await page.route(/\/api\/users\/me\/saved(?:\/ids)?(?:\?|$)/, (route) => {
    const isIds = new URL(route.request().url()).pathname.endsWith("/ids");
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(isIds ? [] : { recipes: [], events: [], experiences: [] }),
    });
  });
}

/**
 * Stateful favourites backend. One route, explicit branching — registering a
 * second, narrower route for `/alerts` would depend on Playwright's
 * last-registered-wins ordering, which is not worth resting an assertion on.
 *
 * The GET body carries BOTH shapes the app needs from this one endpoint:
 * `producer_id` for lib/favorites-cache.js (FavoritesResponseSchema) and the
 * nested `producer` for the /favorites page row (FavoriteWithProducerSchema).
 */
async function mockFavorites(page: Page, store: FavStore) {
  // The «שיתוף» button on /favorites asks whether a link exists. The stub token is
  // no session the backend knows, so the real answer is a 401 and a sign-out.
  await page.route("**/api/users/me/favorites-share", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ token: null }) }),
  );
  await page.route(/\/api\/users\/me\/favorites(?:\/|\?|$)/, async (route) => {
    const req = route.request();
    const method = req.method();
    const path = new URL(req.url()).pathname;

    // /favorites/{id}/alerts — a different resource. Answer it so the inline
    // panel does not error, but do NOT count it: the zero-calls assertions in
    // D3 are about SAVING, and counting alerts would make them lie.
    if (/\/favorites\/[^/]+\/alerts$/.test(path)) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ enabled: false }),
      });
    }

    const m = path.match(/\/favorites\/([^/]+)$/);
    const id = m ? decodeURIComponent(m[1]) : null;
    store.calls.push({ method, id });

    if (method === "GET" && !id) {
      const rows = [...store.ids].map((pid) => ({
        producer_id: pid,
        created_at: "2026-08-12T00:00:00Z",
        producer:
          store.producer && String(store.producer.id) === String(pid)
            ? store.producer
            : { id: pid, name: "עסק" },
      }));
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(rows),
      });
    }

    if (method === "POST" && id) {
      if (store.failPost) {
        return route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ detail: "stubbed failure" }),
        });
      }
      store.ids.add(id);
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    }

    if (method === "DELETE" && id) {
      store.ids.delete(id);
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    }

    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
}

/** Any producer will do for favourites; `pickProducer` sorts by id, so the
 *  choice is deterministic across runs. */
const ANY_PRODUCER = {
  label: "any producer (favourites are not gated on a producer attribute)",
  matches: () => true,
};

test.describe("MEH-215 journey D — favourites", () => {
  test("D1: saving from the detail page persists past the optimistic paint, and reaches /favorites", async ({
    page,
    request,
  }) => {
    const producer = await pickProducer(request, ANY_PRODUCER);
    const store = newStore(producer);

    await stubSignedIn(page);
    await mockFavorites(page, store);
    await page.goto(detailPath(producer));

    const heart = favHeart(page);
    await expect(heart).toBeVisible();
    await heartCanSave(page, heart);

    // Wait for the ROUND-TRIP, not the paint. FavoriteButton.jsx:113-117 flips
    // local state and the shared cache BEFORE the request and reverts on
    // failure, so an assertion taken immediately after the click passes even
    // when the save fails. This is the half that survives the revert window.
    const [saveResponse] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          /\/api\/users\/me\/favorites\/[^/]+$/.test(new URL(r.url()).pathname),
      ),
      heart.click(),
    ]);
    expect(saveResponse.status()).toBe(200);

    const posts = store.calls.filter((c) => c.method === "POST");
    expect(posts, "one tap must issue exactly one POST").toHaveLength(1);
    expect(
      String(posts[0].id),
      "the POST must carry THIS producer's id, not an arbitrary one",
    ).toBe(String(producer.id));

    // Settled state, after the response resolved.
    await expect(heart).toHaveAttribute("aria-pressed", "true");

    // SECOND SUBSCRIBER. The cache is shared (MEH-1325), so the clicked heart
    // alone proves nothing — /favorites reads the same source, and because the
    // mock is stateful this reflects the POST above rather than a fixture.
    // `?? ""` would make toContainText vacuous — every string contains the
    // empty substring — so the name is asserted present BEFORE it is used as
    // the needle. Flagged by the CI reviewer on this PR.
    expect(producer.name, "the feed row must carry a name to match on").toBeTruthy();
    await page.goto("/favorites");
    await expect(page.getByTestId("producer-card")).toHaveCount(1);
    await expect(page.getByTestId("producer-card").first()).toContainText(
      String(producer.name),
    );
  });

  test("D1-revert: a REJECTED save does not stick — the heart reverts and /favorites stays empty", async ({
    page,
    request,
  }) => {
    // The discriminating case. Without it, D1 passes against a backend that
    // accepts nothing: the optimistic paint alone would carry the assertion.
    const producer = await pickProducer(request, ANY_PRODUCER);
    const store = newStore(producer);
    store.failPost = true;

    await stubSignedIn(page);
    await mockFavorites(page, store);
    await page.goto(detailPath(producer));

    const heart = favHeart(page);
    await expect(heart).toBeVisible();
    await heartCanSave(page, heart);

    await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          /\/api\/users\/me\/favorites\/[^/]+$/.test(new URL(r.url()).pathname),
      ),
      heart.click(),
    ]);

    await expect(
      heart,
      "a 500 must revert the optimistic fill (FavoriteButton.jsx reverts both state and cache)",
    ).toHaveAttribute("aria-pressed", "false");

    await page.goto("/favorites");
    await expect(page.getByTestId("producer-card")).toHaveCount(0);
  });

  test("D2: removing from /favorites issues a DELETE and empties the list", async ({
    page,
    request,
  }) => {
    const producer = await pickProducer(request, ANY_PRODUCER);
    const store = newStore(producer);
    store.ids.add(String(producer.id)); // already saved

    await stubSignedIn(page);
    await mockFavorites(page, store);
    await page.goto("/favorites");

    const card = page.getByTestId("producer-card").first();
    await expect(card).toBeVisible();
    await hydrated(card.getByTestId("card-heart"), "the saved card's heart");

    const [deleteResponse] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "DELETE" &&
          /\/api\/users\/me\/favorites\/[^/]+$/.test(new URL(r.url()).pathname),
      ),
      card.getByTestId("card-heart").click(),
    ]);
    expect(deleteResponse.status()).toBe(200);

    const deletes = store.calls.filter((c) => c.method === "DELETE");
    expect(deletes, "one tap must issue exactly one DELETE").toHaveLength(1);
    expect(String(deletes[0].id)).toBe(String(producer.id));
    expect(store.ids.has(String(producer.id))).toBe(false);

    // MEH-2034: the live list now empties, and this assertion is the whole
    // point of the fix.
    //
    // This comment block used to explain why the count was asserted in NEITHER
    // direction: measured (run 31620486228), the row was still rendered after
    // the DELETE resolved — 44 polls over 20s, count 1 — because
    // `FavoritesClient` held its rows in local `useState` and never called
    // `subscribeFavorites`, making /favorites the one favourites surface
    // outside the shared cache. Asserting 0 then would have encoded a fix that
    // did not exist; asserting 1 would have frozen the defect.
    //
    // That is no longer a dodge to preserve — it is the RED half of the
    // MEH-1619 discrimination pair, already observed and recorded above with
    // its run id. This line is the green half: it fails against the shipped
    // behaviour that run measured, and passes only once the page reads the
    // shared cache.
    await expect(page.getByTestId("producer-card")).toHaveCount(0);

    // And the removal must still PERSIST — a row hidden by the cache but never
    // deleted server-side would pass the line above and fail here.
    await page.reload();
    await expect(page.getByTestId("producer-card")).toHaveCount(0);
  });

  test("D3a (guest, CARD): two hearts stay filled after a reload, and /favorites lists both", async ({
    page,
  }) => {
    // No stubSignedIn: this is a guest. The favourites routes are still mocked
    // so that a call, if one were made, is COUNTED rather than 401'd by the
    // real backend.
    const store = newStore();
    await mockFavorites(page, store);
    await page.goto("/producers");

    const hearts = page.getByTestId("card-heart");
    // Server HTML until React owns it: a tap before that does nothing
    // (WebKit, runs 51006836868 and 51114406243).
    await hydrated(hearts.first(), "the first card's heart");
    for (const n of [0, 1]) {
      await hearts.nth(n).click();
      await expect(hearts.nth(n)).toHaveAttribute("aria-pressed", "true");
    }
    await expect(page.getByRole("dialog"), "no sign-in wall on a save").toHaveCount(0);

    await page.reload();
    await expect(page.locator('[data-testid="card-heart"][aria-pressed="true"]')).toHaveCount(2);

    await page.goto("/favorites");
    expect(new URL(page.url()).pathname, "a guest is not sent to /login").toMatch(/\/favorites$/);
    await expect(page.getByTestId("producer-card")).toHaveCount(2);

    // Taking one off the list removes its card, and it stays gone.
    await page.getByTestId("card-heart").first().click();
    await expect(page.getByTestId("producer-card")).toHaveCount(1);
    await page.reload();
    await expect(page.getByTestId("producer-card")).toHaveCount(1);

    expect(store.calls, "a guest must not reach the account's favourites API").toEqual([]);
  });

  test("D3b (guest, DETAIL): the heart fills in place and survives a reload", async ({
    page,
    request,
  }) => {
    const producer = await pickProducer(request, ANY_PRODUCER);
    const store = newStore(producer);
    await mockFavorites(page, store);
    await page.goto(detailPath(producer));

    const heart = favHeart(page);
    await expect(heart).toBeVisible();
    await hydrated(heart, "the business page's heart");
    // Captured BEFORE the click: comparing page.url() to itself afterwards
    // would be true no matter what the app did.
    const pathBefore = new URL(page.url()).pathname;
    await heart.click();
    await expect(heart).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(new URL(page.url()).pathname, "the tap must not navigate").toBe(pathBefore);

    await page.reload();
    await expect(favHeart(page)).toHaveAttribute("aria-pressed", "true");
    expect(store.calls, "a guest must not reach the account's favourites API").toEqual([]);
  });

  test("D3c (guest signs in): the browser's saves move to the account, and the browser lets go of them", async ({
    page,
    request,
  }) => {
    const producer = await pickProducer(request, ANY_PRODUCER);
    const store = newStore(producer);
    await mockFavorites(page, store);
    await page.goto(detailPath(producer));
    const heart = favHeart(page);
    await hydrated(heart, "the business page's heart");
    await heart.click();
    await expect(heart).toHaveAttribute("aria-pressed", "true");
    expect([...store.ids]).toEqual([]);

    await stubSignedIn(page);
    // Again, after stubSignedIn: its catch-all route would win over the first.
    await mockFavorites(page, store);
    await page.goto("/favorites");
    await expect(page.getByTestId("producer-card")).toHaveCount(1);
    expect([...store.ids], "the save reached the account").toEqual([String(producer.id)]);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("guest_favorites") ?? "[]"))
      .toBe("[]");

    // One move, not one per load.
    await page.reload();
    await expect(page.getByTestId("producer-card")).toHaveCount(1);
    expect(store.calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });
});
