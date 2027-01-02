/**
 * Module:   _stable-catalog
 * Purpose:  Drop the businesses that another test run created and will delete,
 *           so a spec that picks "some business from the catalog" opens one
 *           that will still exist a second later.
 * Does NOT: fetch anything; each spec keeps its own GET /api/producers.
 * Related:  flows/19-publish-approve-visible.spec.ts:46 (E2E-MEH216-<ts>),
 *           flows/22-register-personas.spec.ts:101 (E2E-MEH1274-<ts>),
 *           flows/40-rejected-resubmit-loop.spec.ts:29 (E2E-MEH2210-<ts>),
 *           flows/46-owner-invite.spec.ts:100 (e2e-<base36 ts>-<rand>, approved
 *           through POST /admin/producers).
 * History:  MEH-3845. The WebKit core job then ran against the one Railway
 *           staging backend, even on a PR (today only staging's nightly and manual
 *           runs do, e2e.yml E2E_API_URL), next to other runs whose register-and-approve specs create a public
 *           business and delete it in `finally`. producer-detail took such a
 *           business from the catalog, and by the time the page asked for it
 *           the API answered 404 («לא מצאנו את בית העסק הזה. נסו לחפש אותו שוב.»), so the
 *           root count stayed 0 for 20 s (run 45903855450, job 140196376930).
 *           MEH-4084: also the PR backend's order-taking business
 *           (backend/scripts/seed_order_journey_demo.py), which belongs to
 *           flows/57-order-journey: its page leads with «להזמנה» instead of the
 *           contact button, which a spec picking "a business with WhatsApp"
 *           does not expect. MEH-4186: the two delivery-days businesses
 *           (backend/scripts/seed_delivery_days_demo.py), for the same reason.
 *           24/12: `stableCards` is the same rule for a spec that taps a card
 *           it sees instead of a row it read. Two specs of 58-back-keeps-the-list
 *           tapped the newest card, flows/46's «dead-link» business, after it
 *           was deleted (staging run 51483381091): «בית העסק הזה כבר לא במהמקור».
 */

import type { Locator } from "@playwright/test";

/** The tags the self-cleaning specs write into the business name. */
export const RUN_FIXTURE_NAME = /\bE2E-MEH\d+-\d+\b|\be2e-[0-9a-z]{6,}-[0-9a-z]{3,}\b/;

/** Businesses seeded for one spec only (slug), kept out of every "any business" pick. */
export const SPEC_ONLY_SLUGS: readonly string[] = ["order-journey-demo", "delivery-days-demo", "delivery-one-point-demo", "farm-by-weight-demo", "cake-order-demo"];

/** The catalog without other runs' temporary businesses and spec-only ones. */
export function stableCatalog<T extends object>(list: T[]): T[] {
  // An event or a group buy carries its tag in `title`, not `name`.
  return list.filter((p) => {
    const row = p as { name?: unknown; title?: unknown; slug?: unknown };
    return (
      !RUN_FIXTURE_NAME.test(String(row.name ?? row.title ?? "")) &&
      !SPEC_ONLY_SLUGS.includes(String(row.slug ?? ""))
    );
  });
}

/** The business cards inside `grid`, without other runs' temporary businesses. */
export function stableCards(grid: Locator): Locator {
  return grid.getByTestId("producer-card").filter({ hasNotText: RUN_FIXTURE_NAME });
}
