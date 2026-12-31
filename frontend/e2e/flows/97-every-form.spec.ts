/**
 * Spec:     97-every-form (MEH-4467)
 * Purpose:  Every form on the site (../form-list.ts) is filled in and sent six
 *           ways: empty, with mistakes, right with no network, right after the
 *           session ended, right while the server fails, and right.
 *           Each time the person is told what happened, in words that are seen
 *           and that a screen reader says; a wrong form saves nothing; a failed
 *           one keeps what was typed; a saved one is there after a reload.
 * Why:      25/12/2026 (Sapir: checks must cover everything). Each form had been
 *           checked by hand once, and ten kinds of fault came back in new ones.
 * Closest:  95-every-page-slow-and-failed answers reads, 96-every-page-press-twice
 *           holds every write; neither fills a form in and lets it save.
 * Does NOT: judge the wording, press a form's other buttons, or upload a file.
 *           What is not a form, and why, is in form-list.ts «NOT_FORMS».
 * Runs:     the self-tests in every E2E run. The forms only at night, in the job
 *           that sets EVERY_FORM, and locally: never against staging, because
 *           they save real rows. They need a fresh example database.
 * Control:  the self-tests, one good form and one with each fault; and a form
 *           whose send button is not found fails, it is never skipped.
 */
import { request, type Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { EXAMPLE_LINKS, SCANNED } from "../axe-routes";
import { FORMS, UPLOADS, type FormEntry, type UploadEntry } from "../form-list";
import { GUEST_PAGES, keepRefreshedSession, resolvePath, sessionOf } from "./_every-page";
import { faults, givePhotos, photoFaults, sendFourWays } from "./_form-check";

test.use({ loadGuard: "off" });
test.describe.configure({ timeout: 90_000 });

test.beforeEach(({}, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move: what a form says is the same on every size
  test.skip(info.project.name !== "mobile", "the phone project only");
});

/** Each form comes from its own visitor: the limits per minute are per address, and all the forms share one computer. */
test.use({ extraHTTPHeaders: async ({}, use, info) => use({ "x-real-ip": `10.${info.repeatEachIndex}.${info.parallelIndex}.${(Date.now() >> 3) % 250}` }) });

const nameOf = ({ file, which }: FormEntry | UploadEntry) => [file.replace(/^app\/\[locale\]\/|^components\//, ""), which].filter(Boolean).join(" · ");

/** Who fills it in: nobody, the role's shared account, or an account of its own. */
async function signedIn({ role, as, profile }: FormEntry | UploadEntry, baseURL: string, headers: Record<string, string>) {
  if (role === "guest") return undefined;
  if (!as) return sessionOf(role);
  const ctx = await request.newContext({ baseURL, extraHTTPHeaders: headers });
  const answer = await ctx.post("/api/auth/login", { data: { email: as, password: process.env[role === "producer" ? "DEMO_OWNER_PASSWORD" : "DEMO_CONSUMER_PASSWORD"] } });
  expect(answer.ok(), `${as} signs in`).toBe(true);
  const { access_token: token } = (await answer.json()) as { access_token: string };
  if (profile) expect((await ctx.patch("/api/users/me", { data: profile, headers: { Authorization: `Bearer ${token}` } })).ok(), `the profile of ${as} is set`).toBe(true);
  const { cookies } = await ctx.storageState();
  await ctx.dispose();
  return { cookies, origins: [{ origin: baseURL, localStorage: [{ name: "token", value: token }] }] };
}

async function addressOf(page: Page, { role, at }: FormEntry | UploadEntry): Promise<string> {
  const listed = (role === "guest" ? GUEST_PAGES : SCANNED[role]).find((p) => p.route === at);
  return EXAMPLE_LINKS[at] ?? (listed ? resolvePath(page, listed) : at);
}

/** The rounds of one line of the list, and what is wrong in them. */
async function roundsOf(page: Page, entry: FormEntry | UploadEntry, address: string) {
  if ("send" in entry) {
    const rounds = await sendFourWays(page, entry, address);
    return { rounds, wrong: faults(entry, rounds) };
  }
  const rounds = await givePhotos(page, entry, address);
  return { rounds, wrong: photoFaults(rounds) };
}

/** The next form signs in with the same saved session. */
async function keepSessionFor(page: Page, { role, as }: FormEntry | UploadEntry): Promise<void> {
  if (role !== "guest" && !as) await keepRefreshedSession(page, role);
}

function check(entry: FormEntry | UploadEntry): void {
  test.describe(entry.role, () => {
    test.use({ storageState: async ({ baseURL, extraHTTPHeaders }, use) => use(await signedIn(entry, baseURL!, extraHTTPHeaders ?? {})) });

    test(`${nameOf(entry)}${"send" in entry ? "" : " · photo"}`, async ({ page }) => {
      const address = await addressOf(page, entry);
      const { rounds, wrong } = await roundsOf(page, entry, address);
      await test.info().attach("rounds", { body: JSON.stringify(rounds, null, 1), contentType: "application/json" });
      expect(wrong).toEqual([]);
      await keepSessionFor(page, entry);
    });
  });
}

/** The forms save real rows, so the target is this computer, whatever the job says. */
const HERE = /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(process.env.PLAYWRIGHT_BASE_URL || process.env.TEST_URL || "http://localhost:3000");
const LISTED = HERE && (!process.env.CI || process.env.EVERY_FORM === "1") ? FORMS : [];

for (const entry of LISTED.filter((e) => !e.turn)) check(entry);
for (const entry of LISTED.length > 0 ? UPLOADS : []) check(entry);
for (const turn of new Set(LISTED.flatMap((e) => e.turn ?? []))) {
  test.describe(turn, () => {
    test.describe.configure({ mode: "default" }); // in order, in one worker; a failure does not stop the next
    for (const entry of LISTED.filter((e) => e.turn === turn)) check(entry);
  });
}

/** A small form with one text, and the ways it can be wrong. */
type Fault = "none" | "quiet" | "saves anything" | "locked" | "loses the text" | "does not keep" | "extra key" | "English" | "dead button" | "silent offline";
const FORM = (fault: Fault, kept: string) => `<!doctype html><html lang="he" dir="rtl"><main>
<form novalidate><label for="message">הודעה</label><input id="message" required value="${kept}" aria-describedby="why"><p id="why"></p>
<button type="submit">שליחה</button></form><p id="told" ${fault === "quiet" ? "" : 'role="status"'}></p>
<script>
const fault = ${JSON.stringify(fault)}, box = document.querySelector("input"), why = document.querySelector("#why"), told = document.querySelector("#told"), send = document.querySelector("button");
if (fault === "locked") { send.disabled = !box.value; box.oninput = () => { send.disabled = !box.value.trim(); }; }
document.querySelector("form").onsubmit = async (e) => {
  e.preventDefault();
  if (fault === "dead button") return;
  if (!box.value.trim() && fault !== "saves anything") {
    if (fault === "quiet") { told.textContent = "כתבו הודעה"; return; }
    why.textContent = "כתבו הודעה"; box.setAttribute("aria-invalid", "true"); box.focus(); return;
  }
  const answer = await fetch("/api/contact", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: box.value, ...(fault === "extra key" ? { colour: 1 } : {}) }) }).catch((e) => { if (fault === "silent offline") throw e; return { ok: false }; });
  if (!answer.ok && fault === "loses the text") box.value = "";
  told.textContent = answer.ok ? "נשלח" : fault === "English" ? "Request failed with status code 500" : "לא נשלח, נסו שוב";
};
</script></main></html>`;

/** The good form behind a sign-in. Like ExperienceForm it asks the server about its text by itself, and it covers itself when told 401. */
const ASKS_BY_ITSELF = (kept: string) => FORM("none", kept).replace("</main>", `</main>
<div role="dialog" data-testid="sign-in-again" hidden><h2 tabindex="-1">צריך להיכנס שוב</h2><input id="again-email"><input id="again-password"><button type="button" data-testid="again-submit">התחברות</button></div>
<script>
const page = document.querySelector("main"), cover = document.querySelector("[data-testid=sign-in-again]"), ask = window.fetch;
window.fetch = async (...sent) => {
  const answer = await ask(...sent);
  if (answer.status === 401 && cover.hidden) { page.inert = true; cover.hidden = false; cover.querySelector("h2").focus(); }
  return answer;
};
setInterval(() => { if (cover.hidden) window.fetch("/api/experiences/validate", { method: "POST" }).catch(() => {}); }, 5);
cover.querySelector("button").onclick = async () => { await ask("/api/auth/login", { method: "POST" }); cover.remove(); page.inert = false; };
</script>`);

const SELF: [Fault, RegExp | null][] = [
  ["none", null],
  ["quiet", /^empty: nothing announced; on the screen only: «כתבו הודעה»$/],
  ["saves anything", /^empty: it was saved/],
  ["locked", /^empty: the send button is locked and does not say why$/],
  ["loses the text", /^the server failed: what was typed is gone/],
  ["does not keep", /^saved, but after a reload it is not there/],
  ["extra key", /^sent and dropped, .*colour$/],
  ["English", /^failed: the message is not in Hebrew/],
  ["dead button", /^filled in: nothing was sent/],
  ["silent offline", /^no network: nothing announced/],
];

test.describe("the check itself", () => {
  for (const [fault, found] of SELF) {
    const expected = found ? expect.arrayContaining([expect.stringMatching(found)]) : [];

    test(`a form with this fault: ${fault}`, async ({ page }) => {
      let kept = "";
      await page.route("**/form-self-test", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: FORM(fault, kept) }));
      await page.route("**/api/contact", (route) => {
        if (fault !== "does not keep") kept = (route.request().postDataJSON() as { message: string }).message;
        return route.fulfill({ json: {} });
      });
      const entry: FormEntry = { file: "self-test", role: "guest", at: "/form-self-test", send: "שליחה" };
      expect(faults(entry, await sendFourWays(page, entry, entry.at))).toEqual(expected);
    });
  }

  test("a form that asks the server about its text by itself", async ({ page }) => {
    let kept = "";
    await page.route("**/form-self-test", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: ASKS_BY_ITSELF(kept) }));
    await page.route("**/api/contact", (route) => {
      kept = (route.request().postDataJSON() as { message: string }).message;
      return route.fulfill({ json: {} });
    });
    await page.route("**/api/experiences/validate", (route) => route.fulfill({ json: {} }));
    const entry: FormEntry = { file: "self-test", role: "producer", at: "/form-self-test", send: "שליחה" };
    const rounds = await sendFourWays(page, entry, entry.at);
    expect(rounds.ended.said, "the press on send is what finds the session ended").toBe("צריך להיכנס שוב");
    expect(faults(entry, rounds)).toEqual([]);
  });

  test("«#its-test-id last» presses the last choice of a group, whatever it is called", async ({ page }) => {
    const pressed: string[] = [];
    await page.exposeFunction("pressed", (hour: string) => pressed.push(hour));
    let kept = "";
    const hours = ["14:00", "15:00"].map((hour) => `<button type="button" role="radio" aria-checked="false" onclick="pressed('${hour}')">${hour}</button>`).join("");
    await page.route("**/form-self-test", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: FORM("none", kept).replace("<main>", `<main><div role="radiogroup" aria-label="שעה" data-testid="hours">${hours}</div>`) }));
    await page.route("**/api/contact", (route) => {
      kept = (route.request().postDataJSON() as { message: string }).message;
      return route.fulfill({ json: {} });
    });
    const entry: FormEntry = { file: "self-test", role: "guest", at: "/form-self-test", send: "שליחה", choose: ["#hours last"] };
    expect(faults(entry, await sendFourWays(page, entry, entry.at))).toEqual([]);
    expect([...new Set(pressed)]).toEqual(["15:00"]);
  });
});
