import { test, expect, type Page } from "./_cloudinary-stub";
import { installLoadGuard } from "./_load-guard";
import { pickProducer, detailPath, REQUIREMENTS } from "./_producer-fixture";
import { ERROR_TITLES, randomWalk, seededRandom, type Walk } from "./_random-taps";
import { signInAs } from "./_real-session";

/**
 * Spec:     82-random-taps (MEH-4300, the nightly «monkey»)
 * Purpose:  A finger that taps, double taps, drags, types and goes back at
 *           random must not crash a page, freeze it or leave it blank. Every
 *           other spec walks a path somebody thought of.
 * Runs:     the nightly run and a manual run of e2e.yml, and any local run.
 *           Not on PRs or staging pushes: a random find there would block a
 *           change that did not cause it. The self-tests run everywhere, so a
 *           PR that breaks the monkey itself is red. A nightly red holds the
 *           merge queue (staging_health.py) like any other nightly spec: the
 *           retry walks the same seed, so only a find that repeats is red, and
 *           one that does not gets a flaky card.
 * Seed:     the CI run's id, so each night walks elsewhere and a retry walks
 *           the same way. Replay a night here:
 *           GITHUB_RUN_ID=<run> npx playwright test 82-random --project=mobile
 * Writes:   none leave the browser (`_random-taps.ts` answers them 503).
 * Control:  most steps must really happen (`acted`), and the self-tests show
 *           a planted crash, freeze, blank page and error screen are found.
 */

const NIGHTLY_EVENTS = ["schedule", "workflow_dispatch"];
const RUNS_HERE = !process.env.CI || NIGHTLY_EVENTS.includes(process.env.GITHUB_EVENT_NAME ?? "");
const SEED = process.env.GITHUB_RUN_ID ?? "local";
/** One walk a night: every night is another seed, and the shard has a 30-minute
 *  cap (22-27 used, 23/12). Three on a developer's machine. */
const ROUNDS = process.env.CI ? 1 : 3;
const PER_ROUND = 40;
/** Of the steps asked for, the share that must have happened. */
const MIN_ACTED = 0.8;

const asOwner = (page: Page) => signInAs(page, "producer");
const PAGES: Array<{ name: string; path: (page: Page) => Promise<string>; before?: (page: Page) => Promise<unknown> }> = [
  { name: "home", path: async () => "/" },
  { name: "businesses", path: async () => "/producers" },
  { name: "map", path: async () => "/map" },
  { name: "business page", path: async (page) => detailPath(await pickProducer(page.request, REQUIREMENTS.contactable)) },
  { name: "events", path: async () => "/events" },
  { name: "group buys", path: async () => "/group-buys" },
  { name: "join", path: async () => "/join" },
  { name: "business sign-up", path: async () => "/register/producer" },
  { name: "owner dashboard", path: async () => "/producer/dashboard", before: asOwner },
  { name: "owner edit page", path: async () => "/producer/dashboard/edit", before: asOwner },
];

test.beforeEach(({}, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move: real touch taps need a touch device
  test.skip(info.project.name !== "mobile", "a touch phone: the mobile project only");
});

test.describe("random taps: self-tests", () => {
  test.use({ loadGuard: "off" }); // the crash is planted; the walk reads its own guard

  const ORIGIN = "http://monkey.test";
  async function walkOver(page: Page, html: string, seed = "self-test"): Promise<Walk> {
    await page.route(`${ORIGIN}/**`, (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: `<meta name="viewport" content="width=device-width"><h1>דף</h1>${html}` }));
    const guard = await installLoadGuard(page);
    return randomWalk(page, { path: `${ORIGIN}/`, seed, rounds: 1, perRound: 15, origin: ORIGIN, guard, browserName: "chromium" });
  }
  const BUTTON = (js: string) => `<button style="width:300px;height:300px" onclick="${js}">go</button>`;

  for (const [what, html, found] of [
    ["a crash in a tap handler", BUTTON("null.x"), /pageerror/],
    ["a blank page", BUTTON("document.body.replaceChildren()"), /blank page/],
    ...ERROR_TITLES.map((title) => [`the error screen "${title}"`, BUTTON(`document.querySelector('h1').textContent='${title}'`), /error screen/] as const),
    ["a frozen page", BUTTON("const t=Date.now();while(Date.now()-t<16000);"), /frozen/],
  ] as const) {
    test(`self-test: ${what} is found, with its seed`, async ({ page }) => {
      const walk = await walkOver(page, html);
      expect(walk.problems.join("\n")).toMatch(found);
      expect(walk.problems.join("\n")).toContain("seed \"self-test\"");
    });
  }

  test("self-test: a healthy page passes, and a write and a link away stay inside", async ({ page }) => {
    // A beacon too: the WhatsApp click is counted with one.
    const walk = await walkOver(page, `${BUTTON("fetch('/api/contact',{method:'POST'});navigator.sendBeacon('/api/newsletter','x')")}<a href="https://elsewhere.test/" style="display:block;height:200px">away</a>`);
    expect(walk.problems).toEqual([]);
    expect(walk.writes).toContain("POST /api/contact");
    expect(walk.writes, "a beacon left the browser").toContain("POST /api/newsletter");
    expect(walk.steps.join("\n"), "control: the link away was tapped").toContain("a[away]");
    expect(page.url()).toBe(`${ORIGIN}/`);
  });

  const HYDRATION_ERROR = "throw new Error('Minified React error #418')";
  const EARLY_BACK = "dispatchEvent(new PopStateEvent('popstate'));";

  test("self-test: the hydration error of an early Back is excused, also after the next page load", async ({ page }) => {
    const walk = await walkOver(page, BUTTON(`if(window.n){location.reload();return}n=1;${EARLY_BACK}${HYDRATION_ERROR}`));
    expect(walk.problems).toEqual([]);
    expect(walk.steps.filter((s) => s.includes("button[go]")).length, "control: the error was thrown, then the page left").toBeGreaterThan(2);
  });

  for (const [what, js] of [
    ["with no early Back", HYDRATION_ERROR],
    ["after an excused one, in the same page", `if(!window.n){n=1;${EARLY_BACK}}${HYDRATION_ERROR}`],
  ] as const) {
    test(`self-test: a hydration error ${what} is found`, async ({ page }) => {
      const walk = await walkOver(page, BUTTON(js));
      expect(walk.problems.join("\n")).toMatch(/hydration mismatch/);
    });
  }

  test("self-test: a tab that crashes is found", async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    // On a tap, so it is the walk's own page that dies, not one it is leaving.
    page.on("console", (m) => {
      if (m.text() === "crash now") cdp.send("Page.crash").catch(() => {}); // never answers: the tab is gone
    });
    const walk = await walkOver(page, BUTTON("console.log('crash now')"));
    expect(walk.problems.join("\n")).toMatch(/the tab crashed/);
  });

  test("self-test: one seed makes one walk, another seed another", () => {
    const five = (seed: string) => {
      const r = seededRandom(seed);
      return [r(), r(), r(), r(), r()];
    };
    expect(five("a")).toEqual(five("a"));
    expect(five("a")).not.toEqual(five("b"));
  });
});

test.describe("random taps: the site", () => {
  test.use({ loadGuard: "off" }); // read inside the walk, so a page error is named with the tap that caused it

  for (const p of PAGES) {
    test(`random taps on: ${p.name}`, async ({ page, baseURL, browserName }, info) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the CI event (env), which the product cannot move: nightly and manual runs only
      test.skip(!RUNS_HERE, "nightly and manual runs only");
      test.setTimeout(240_000);
      const guard = await installLoadGuard(page);
      await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
      await p.before?.(page);
      const walk = await randomWalk(page, {
        path: await p.path(page),
        seed: `${SEED} ${p.name}`,
        rounds: ROUNDS,
        perRound: PER_ROUND,
        origin: new URL(baseURL!).origin,
        guard,
        browserName,
      });
      await info.attach("steps", { body: walk.steps.join("\n"), contentType: "text/plain" });
      expect(walk.problems, walk.problems.join("\n\n")).toEqual([]);
      expect(walk.acted, "control: most of the steps really happened").toBeGreaterThanOrEqual(ROUNDS * PER_ROUND * MIN_ACTED);
    });
  }
});
