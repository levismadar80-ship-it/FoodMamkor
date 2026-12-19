import { expect, type Page, type Response } from "@playwright/test";

/**
 * Module:   _answered-404
 * Purpose:  Open a path whose real 404 status is minted by middleware.js from
 *           a backend lookup (a business slug, /producer/<id>, an entity id),
 *           once that lookup has been ANSWERED, so the spec measures the page
 *           and not the backend's latency at that second.
 * Does NOT: assert anything about the page. The caller still asserts the
 *           status `goto` returns, and everything on the page.
 * Related:  middleware.js producerLookup (fail-open on 5xx / 429 / timeout),
 *           lib/existence-lookup.js (3 s bound, 60 s cache of answered
 *           lookups, 30 s breaker after two timeouts).
 * History:  15/12/2026 — flows/41-not-found-chrome.spec.ts case 3 got 200 on
 *           its try and its retry (WebKit core, PR #6534, job 152542795571).
 *           Railway staging http log, same minute: the middleware's two GETs
 *           of /producers/by-slug/meh-3987-no-such-business were closed by
 *           the client at 2983 ms and 2997 ms (499), while the page's own
 *           fetch of the same URL got its 404 after 1.8–4.5 s. Staging's p50
 *           for by-slug was 500–735 ms in that window (120–180 ms around it).
 *           The middleware failed open, as designed, and the page drew the
 *           not-found copy at 200.
 *
 * Why waiting here is not "a longer timeout": failing open on an unanswered
 * lookup is the product's decision (MEH-1899), tested in vitest with a mocked
 * fetch (MiddlewareProducerId404.test.js and siblings). What an E2E spec can
 * add is what the visitor gets once the backend HAS answered; that answer is
 * cached for 60 s, so after this returns the browser's `goto` reads it.
 * If the middleware never mints a 404 (a regression, or a backend that never
 * answers), the wait fails by name, and every status it saw is in the message.
 *
 * Redirects are followed, as `goto` follows them: `/he/…` is 307'd to `/…`
 * by next-intl before any lookup (localePrefix "as-needed"), so the status
 * read is the final one. The cache is per server process: one `next start`
 * in CI, so the browser reads the answer the poll got. Against a deployment
 * with several warm instances the goto can land on a cold one; not a CI case.
 */
/** Exported so a spec adds it to its budget: > one 30 s breaker window + a 3 s lookup + slack. */
export const ANSWERED_404_WAIT_MS = 45_000;
const WAIT_MS = ANSWERED_404_WAIT_MS;

export async function gotoAfterAnswered404(page: Page, path: string): Promise<Response | null> {
  const seen: number[] = [];
  try {
    await expect
      .poll(
        async () => {
          const status = (await page.request.get(path)).status();
          seen.push(status);
          return status;
        },
        { timeout: WAIT_MS, intervals: [500, 1_000, 2_000] },
      )
      .toBe(404);
  } catch (err) {
    throw new Error(
      `middleware.js never answered 404 for ${path} within ${WAIT_MS / 1000} s; statuses seen: ${seen.join(", ")}. ` +
        "200 = the backend lookup went unanswered and failed open: check the backend's latency first.\n" +
        String(err),
    );
  }
  if (seen.length > 1) console.log(`[answered-404] ${path}: ${seen.join(" → ")}`);
  return page.goto(path);
}
