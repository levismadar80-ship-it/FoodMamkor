// Intercept the page's own JS/CSS chunks by their content, and stop cleanly.
//
// A page asks for dozens of chunks, and some are still on their way when the
// test's last assertion passes. A handler that is then between `route.fetch()`
// and `res.text()` loses its response to the closing context and throws
// «apiResponse.text: Response has been disposed», which fails a test that had
// already passed (55:71 in WebKit, run 51163649911). Playwright's own answer,
// `unrouteAll({ behavior: "wait" })`, also removes the fixture's stubs
// (scripts/checks/e2e-unroute-all-guard.sh), so `settle()` removes this one
// handler and waits for the calls already inside it.
import type { Page, Route } from "@playwright/test";

type Pattern = Parameters<Page["route"]>[0];

/**
 * `onChunk` gets each chunk's text before the page does. Return "handled" when
 * it answered the route itself (an abort); anything else serves the chunk.
 * Call the returned `settle` as the test's last step.
 */
export async function routeChunks(
  page: Page,
  pattern: Pattern,
  onChunk: (route: Route, body: string) => Promise<"handled" | void>,
): Promise<{ settle: () => Promise<void> }> {
  const inFlight = new Set<Promise<void>>();
  const serve = async (route: Route) => {
    const response = await route.fetch();
    const body = await response.text();
    if ((await onChunk(route, body)) === "handled") return;
    await route.fulfill({ response, body });
  };
  const handler = (route: Route) => {
    const call = serve(route).finally(() => inFlight.delete(call));
    inFlight.add(call);
    return call;
  };
  await page.route(pattern, handler);
  return {
    settle: async () => {
      await page.unroute(pattern, handler);
      await Promise.all([...inFlight]);
    },
  };
}
