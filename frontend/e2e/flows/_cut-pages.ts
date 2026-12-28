import type { Page } from "@playwright/test";

/**
 * Module:  _cut-pages
 * Purpose: The network that drops while a page of the site is on its way: every
 *          page Next downloads is cut half-way until `restore()`.
 *          Fault injection on the real answer, not a mock: half of what the
 *          server sent is passed on, then the line drops. page.route cannot
 *          end an answer mid-way, so window.fetch is wrapped.
 * Does NOT: cut the light parts Next asks for by name, the API or any file.
 * Used by: 84-card-opens-ready-page, 97-page-cut-mid-way (MEH-4467).
 */
type Net = { cut: boolean; whole: string[]; broken: string[] };

/** Call before the first goto. A full page load starts it over, cut. */
export async function cutPages(page: Page) {
  await page.addInitScript(() => {
    const net: Net = { cut: true, whole: [], broken: [] };
    (window as unknown as { __net: Net }).__net = net;
    const real = window.fetch;
    window.fetch = async (...args) => {
      const res = await real(...args);
      const h = new Headers(args[1]?.headers);
      // Whole pages only, not the light parts Next asks for by name.
      if (h.get("rsc") !== "1" || h.has("next-router-segment-prefetch") || !res.ok) return res;
      const path = new URL(res.url).pathname;
      (net.cut ? net.broken : net.whole).push(path);
      if (!net.cut) return res;
      const bytes = new Uint8Array(await res.arrayBuffer());
      let sent = false;
      const half = new ReadableStream({
        async pull(c) {
          if (!sent) {
            sent = true;
            c.enqueue(bytes.slice(0, bytes.length / 2));
            return;
          }
          // The page starts to draw from the first half before the line drops.
          await new Promise((r) => setTimeout(r, 300));
          c.error(new TypeError("Load failed"));
        },
      });
      const cut = new Response(half, { status: res.status, headers: res.headers });
      Object.defineProperty(cut, "url", { value: res.url });
      return cut;
    };
  });
  return {
    /** Paths whose download was cut, and paths that arrived whole. */
    seen: () => page.evaluate(() => (window as unknown as { __net: Net }).__net),
    restore: () => page.evaluate(() => { (window as unknown as { __net: Net }).__net.cut = false; }),
  };
}
