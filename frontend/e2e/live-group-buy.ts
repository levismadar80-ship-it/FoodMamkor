/**
 * Module:   live-group-buy
 * Purpose:  Make sure the backend the suite runs against has at least one open
 *           group buy, so /group-buys has a card to open (MEH-4065).
 * Does NOT: log in, delete, close or edit any group buy. It only adds one, and
 *           only when the public list is empty.
 * Related:  e2e/global-setup.ts (the only caller, right after the demo-owner
 *           login) · backend/scripts/seed_demo_business.py `seed_open_group_buy`
 *           (MEH-2981, the same rule, but it runs only when someone runs the
 *           seed by hand) · backend/scripts/_seed_demo_business_p01.py
 *           `DEMO_GROUP_BUY` (the values copied below) ·
 *           e2e/flows/manual/nav-throttled.spec.ts (the spec that failed).
 * History:  MEH-4065 (creation).
 *
 * The demo group buy is seeded with a deadline 14 days ahead. Nothing on
 * staging reseeds it, so every 14 days `GET /group-buys` went empty and the
 * staging E2E went red (381a795, 30/11/2026). The suite now refills it itself.
 * A PR run's backend is seeded fresh, so there the list is never empty and
 * this does nothing. Two shards that start together can both see an empty
 * list and both add one: harmless (identical cards, the spec opens the first).
 */

export const DAYS_AHEAD = 14;

/** True when the `GET /group-buys` body holds no group buy. */
export function listIsEmpty(body: unknown): boolean {
  if (Array.isArray(body)) return body.length === 0;
  if (body && typeof body === "object" && Array.isArray((body as { items?: unknown }).items)) {
    return (body as { items: unknown[] }).items.length === 0;
  }
  // An unexpected shape is not proof of an empty list: leave the data alone.
  return false;
}

/** The `POST /group-buys` body: the seed's DEMO_GROUP_BUY, deadline from `now`. */
export function demoGroupBuyPayload(now: Date) {
  return {
    title: "קבוצת רכישה: שק קמח כוסמין מלא",
    description:
      "שק קמח כוסמין מלא מטחינת אבן, ישירות מהטחנה. מתחלקות בשק ומוזילות " +
      "את המחיר לקילו. איסוף מהמאפייה בזכרון יעקב.",
    product_name: "קמח כוסמין מלא, טחינת אבן",
    unit: 'ק"ג',
    price_per_unit_regular: 18,
    price_per_unit_group: 13,
    min_participants: 2,
    max_participants: 20,
    deadline: new Date(now.getTime() + DAYS_AHEAD * 24 * 60 * 60 * 1000).toISOString(),
    fulfillment_note: "איסוף מהמאפייה, יום ה' שאחרי סגירת הקבוצה, 08:00-13:00.",
  };
}

/** The two calls this module makes, so a unit test can stand in for the backend. */
export type Api = {
  get(url: string): Promise<{ ok(): boolean; status(): number; json(): Promise<unknown> }>;
  post(
    url: string,
    init: { data: unknown; headers: Record<string, string> },
  ): Promise<{ ok(): boolean; status(): number }>;
};

export type Outcome = "present" | "created" | "failed";

/**
 * Add one open group buy as the logged-in owner when the public list is empty.
 * `ctx`, not `api`: the API-contract audit reads `api.<method>(` as an app
 * api-client call, and this raw request carries the /api proxy prefix (MEH-1241).
 * Never throws: a failure is logged and the spec that needs the card fails with
 * its own message, instead of the whole run executing 0 tests.
 */
export async function ensureLiveGroupBuy(
  ctx: Api,
  accessToken: string,
  now: Date = new Date(),
  log: (msg: string) => void = console.warn,
): Promise<Outcome> {
  try {
    const list = await ctx.get("/api/group-buys");
    if (!list.ok()) {
      log(`[global-setup] GET /api/group-buys returned ${list.status()}; not adding a group buy.`);
      return "failed";
    }
    if (!listIsEmpty(await list.json())) return "present";
    const res = await ctx.post("/api/group-buys", {
      data: demoGroupBuyPayload(now),
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok()) {
      log(`[global-setup] /group-buys was empty and POST /api/group-buys returned ${res.status()} (429 = the 10/hour create limit).`);
      return "failed";
    }
    log(`[global-setup] /group-buys was empty; added the demo group buy (deadline in ${DAYS_AHEAD} days).`);
    return "created";
  } catch (err) {
    log(`[global-setup] could not check /group-buys: ${String(err)}`);
    return "failed";
  }
}
