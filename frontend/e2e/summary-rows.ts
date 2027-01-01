import type { Page, Route } from "@playwright/test";

type Reads = [address: RegExp, change: (answer: any) => object][];

/**
 * The one booking of the example month, for the pictures of the page and of the
 * window that reports it. Until charging begins (pricing.CHARGING_FROM) the
 * server counts no booking, so the summary says «one order» and lists none.
 * The sums are the summary's own, so the row can't disagree with its total.
 */
export const SUMMARY_ROWS: Reads = [
  [
    /\/billing\/statements\/[^/]+$/,
    (answer) => ({
      ...answer,
      rows: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          kind: "product_order",
          name: "הזמנה לדוגמה",
          quantity: 1,
          value_agorot: answer.value_agorot,
          commission_agorot: answer.commission_agorot,
          cancelled: false,
          report: null,
          counted_at: answer.sent_at ?? `${answer.month}-10T09:00:00Z`,
        },
      ],
    }),
  ],
];

/** The server's answers to these addresses, changed on the way to the page. */
export async function changeReads(page: Page, reads: Reads = []): Promise<void> {
  for (const [address, change] of reads) {
    await page.route((url) => address.test(url.pathname), async (route: Route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      await route.fulfill({ response, json: change(await response.json()) });
    });
  }
}
