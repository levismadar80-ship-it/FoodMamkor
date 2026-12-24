/**
 * Spec:     96-every-page-press-twice (MEH-4467)
 * Purpose:  No button on any page sends the same write twice when it is
 *           pressed twice while the first request is still out. Every page of
 *           ../axe-routes.ts, as a guest and signed in per role.
 * Found:    24/12/2026, the admin settings' «בדוק WhatsApp» and «בדוק
 *           Cloudinary»: a message and a call, each sent twice.
 * Does NOT: see a switch whose two presses send two different writes, a form
 *           that refused the values it was given, or a button more than two
 *           presses deep (`_press-twice.ts` «Blind to»). The send forms a
 *           visitor meets first (order, contact, event sign-up, newsletter, the
 *           owner's break) are tapped with a real finger in
 *           69-send-once-and-offline.
 * Runs:     in CI nightly, a seventh of the pages a night; the self-tests always.
 * Writes:   none reach the backend; each is held in the browser.
 * Control:  the self-tests: a button with no lock is found, a locked one is not;
 *           and the contact form's page must have sent something.
 */
import { test, expect } from "./_cloudinary-stub";
import { SCANNED } from "../axe-routes";
import { GUEST_PAGES, SIGNED_IN_ROLES, keepRefreshedSession, notProvisioned, resolvePath, sessionOf } from "./_every-page";
import { pressEveryButtonTwice, type PressReport } from "./_press-twice";

test.use({ loadGuard: "off" }); // a held write and a page left mid-request log errors by design
test.describe.configure({ timeout: 400_000 });

test.beforeEach(({}, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move: a handler's lock is the same on every size
  test.skip(info.project.name !== "mobile", "the phone project only");
});

/** What was pressed and what left, kept with the test: a page that sent nothing is seen, not assumed. */
async function note(report: PressReport): Promise<void> {
  test.info().annotations.push({ type: "pressed", description: `${report.pressed.length} buttons, ${report.missed.length} not found again, sent: ${report.writes.join(" · ") || "nothing"}` });
  await test.info().attach("pressed", { body: [...report.pressed, "", "not found again:", ...report.missed].join("\n"), contentType: "text/plain" });
}

/** Where the parts every page shares (the footer, the owner's assistant) are pressed. */
const CHROME_PAGES = new Set(["/", "/producer/dashboard"]);

/**
 * All pages take about 25 minutes of one worker. So on a PR only the self-tests
 * run, and the nightly (or a manual run) takes one seventh of the pages, by the
 * date: each page once a week. Locally all of them run.
 */
const NIGHTLY = ["schedule", "workflow_dispatch"].includes(process.env.GITHUB_EVENT_NAME ?? "");
const DAYS = 7;
const DAY_MS = 86_400_000;
let pages = 0;
function pageTurn(): () => boolean {
  pages += 1;
  const mine = pages % DAYS;
  return () => !process.env.CI || (NIGHTLY && Math.floor(Date.now() / DAY_MS) % DAYS === mine);
}

const ORIGIN = "http://press.test";
const SEND = "fetch('/api/contact',{method:'POST',body:'hi'})";
for (const [what, onclick, found] of [
  ["a button with no lock is found", SEND, ["«||send» sent 2×: POST /api/contact hi"]],
  ["one inside a dialog a button opens is found", "document.querySelector('dialog').showModal()", ["«||send» sent 2×: POST /api/contact hi"]],
  ["a search field is left empty, so the list under it stays", SEND, ["«||send» sent 2×: POST /api/contact hi"]],
  ["a button that locks itself passes", `this.disabled=true;${SEND}`, []],
] as const) {
  test(`self-test: ${what}`, async ({ page }) => {
    await page.route(`${ORIGIN}/`, (r) => r.fulfill({ contentType: "text/html", body: `<main><input type="search" oninput="this.nextElementSibling.remove()"><button onclick="${onclick}">${what.includes("dialog") ? "open" : "send"}</button><dialog><button onclick="${SEND}">send</button></dialog></main>` }));
    const report = await pressEveryButtonTwice(page, `${ORIGIN}/`);
    expect(report.writes, "control: the press sent a write").toEqual(["POST /api/contact hi"]);
    expect(report.doubled).toEqual(found);
  });
}

test.describe("a double press sends once, as a guest", () => {
  for (const entry of GUEST_PAGES) {
    const myTurn = pageTurn();
    test(entry.route, async ({ page }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the CI event and the date, which the product cannot move
      test.skip(!myTurn(), "in CI: nightly, one seventh of the pages a night");
      const report = await pressEveryButtonTwice(page, await resolvePath(page, entry), { chrome: CHROME_PAGES.has(entry.route) });
      await note(report);
      expect(report.doubled, "a write left twice").toEqual([]);
      if (entry.route === "/contact") expect(report.writes.join(), "control: the form was sent").toContain("POST /api/contact");
    });
  }
});

for (const role of SIGNED_IN_ROLES) {
  test.describe(`a double press sends once, signed in as ${role}`, () => {
    const missing = notProvisioned(role);
    // eslint-disable-next-line playwright/no-skipped-test -- gated on a fixture file and an env var, which the product cannot move
    test.skip(missing !== null, missing ?? "");
    test.use({ storageState: async ({}, use) => use(missing ? undefined : sessionOf(role)) });
    for (const entry of SCANNED[role]) {
      const myTurn = pageTurn();
      test(entry.route, async ({ page }) => {
        // eslint-disable-next-line playwright/no-skipped-test -- gated on the CI event and the date, which the product cannot move
        test.skip(!myTurn(), "in CI: nightly, one seventh of the pages a night");
        const report = await pressEveryButtonTwice(page, await resolvePath(page, entry), { chrome: CHROME_PAGES.has(entry.route) });
        await note(report);
        expect(report.doubled, "a write left twice").toEqual([]);
        await keepRefreshedSession(page, role);
      });
    }
  });
}
