import path from "node:path";
import { test, expect } from "@playwright/test";
import { WINDOWS, type WindowEntry } from "../window-list";
import { expectLoaded, keepRefreshedSession, notProvisioned, openReads } from "../flows/_every-page";
import { addressOf, signedIn } from "../flows/_listed-entry";
import { holdEveryWrite } from "../flows/_press-twice";
import { WindowOnPage } from "../flows/_window-check";
import { serveImagesFromCache } from "../visual/image-cache";

/**
 * Module:   every-window.pictures (MEH-4467, Sapir 30/12/2026)
 * Purpose:  Every window of the site (window-list.ts) is opened the way a person
 *           opens it, on a phone and on a computer, pictured, measured and closed.
 *           A window that does not open is a fault, never a skip.
 * Why:      a page's picture shows none of its windows: questions before a
 *           delete, an order's payment and a filter were checked by nobody.
 * Output:   gallery/actual/<who, windows>/<width>/<file · which>.png, and a
 *           second picture of its end when it is longer than the screen.
 * Does NOT: judge a picture, save anything (every write is held), or run
 *           against staging or production, as every-page.pictures.
 * Control:  flows/103-every-window.spec.ts, one good window and one with each fault.
 */

const WHO = { guest: "1 אורחים", consumer: "2 לקוחה", producer: "3 בית עסק", admin: "5 ניהול" };

test.beforeAll(({}, info) => {
  const { hostname } = new URL(info.project.use.baseURL ?? "");
  if (!["localhost", "127.0.0.1"].includes(hostname)) throw new Error(`pictures are taken of a local site only, not of ${hostname}`);
});

/** Each window comes from its own visitor: the limits per minute are per address, and all of them share one computer. */
test.use({ extraHTTPHeaders: async ({}, use, info) => use({ "x-real-ip": `10.${info.repeatEachIndex + 20}.${info.parallelIndex}.${(Date.now() >> 3) % 250}` }) });

const nameOf = ({ file, which }: WindowEntry) => [file.replace(/^app\/\[locale\]\/|^components\//, "").replace(/\.jsx?$/, ""), which].filter(Boolean).join(" · ");

for (const entry of WINDOWS) {
  test.describe(entry.role, () => {
    test.use({ storageState: async ({ baseURL, extraHTTPHeaders }, use) => use(await signedIn(entry, baseURL!, extraHTTPHeaders ?? {})) });

    test(`${nameOf(entry)}`, async ({ page }, info) => {
      const phone = info.project.use.isMobile === true;
      // eslint-disable-next-line playwright/no-skipped-test -- the list says on which of the two screens the window exists
      test.skip(entry.only !== undefined && (entry.only === "phone") !== phone, `only on a ${entry.only}`);
      if (entry.role !== "guest" && !entry.as) expect(notProvisioned(entry.role)).toBeNull();
      await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
      await serveImagesFromCache(page);
      // The player is YouTube's own page: its faults are not ours to mend, and a night must not wait on it (as spec 62).
      await page.route(/youtube-nocookie\.com/, (route) => route.fulfill({ contentType: "text/html", body: '<html lang="he"><title>player</title><body>player</body></html>' }));
      const address = await addressOf(page, entry);
      await holdEveryWrite(page);
      const { saves } = entry;
      if (saves) await page.route("**/api/**", (route) => (route.request().method() === "GET" ? route.fallback() : route.fulfill(saves)));
      for (const [address, change] of entry.reads ?? []) {
        await page.route((url) => address.test(url.pathname), async (route) => {
          if (route.request().method() !== "GET") return route.fallback();
          const response = await route.fetch();
          await route.fulfill({ response, json: change(await response.json()) });
        });
      }
      const reads = openReads(page);
      await page.goto(address);
      await expectLoaded(page, reads, entry.at);
      const shown = new WindowOnPage(page, entry);
      await shown.open();
      await shown.keep(path.join(info.config.metadata.pictures, `${WHO[entry.role]}, חלונות`, info.project.name, nameOf(entry).replaceAll("/", "·")));
      const wrong = [...(await shown.faults()), ...(await shown.close(phone ? "button" : "Escape"))];
      if (entry.role !== "guest" && !entry.as) await keepRefreshedSession(page, entry.role);
      expect(wrong).toEqual([]);
    });
  });
}
