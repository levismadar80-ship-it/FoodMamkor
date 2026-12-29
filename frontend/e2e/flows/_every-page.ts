/**
 * Module:   _every-page
 * Purpose:  Open any page of ../axe-routes.ts as the role that uses it, for a
 *           spec that checks the same thing on every page (12: accessibility,
 *           88: keyboard walk, 94: large text, 95: slow and failed reads,
 *           96: double press).
 *           The pages, their addresses and the signed-in
 *           sessions are here once, so such a spec holds only its own check.
 * Does NOT: check the page; the spec does. Name the pages; ../axe-routes.ts
 *           does, and AxeRouteCoverage.test.js fails a new page that is not
 *           in it, so a new page reaches every spec that uses this file.
 * Related:  12-axe-a11y.spec.ts · 88-focus-not-covered.spec.ts · 94-every-page-big-text.spec.ts ·
 *           96-every-page-press-twice.spec.ts ·
 *           ../global-setup.ts (writes the sessions)
 * History:  MEH-4467 (moved out of spec 12 when a second spec needed it).
 */
import fs from "node:fs";
import path from "node:path";
import { expect, type Page, type Request } from "@playwright/test";
import { EXAMPLE_LINKS, OWN_TEST, pagesOf, type ScanEntry } from "../axe-routes";
import en from "../../messages/en.json";
import he from "../../messages/he.json";
import { watchFailedReads } from "./_owner-sweep";
import { stableCatalog } from "./_stable-catalog";

export type SignedInRole = "producer" | "consumer" | "admin";

/** The address of a page whose own test in spec 12 builds it by hand. */
const OWN_ADDRESS: Record<string, Pick<ScanEntry, "api" | "href">> = {
  "/producer/[id]": { api: "/api/producers", href: (r) => `/producer/${r.id}` },
};

/** Every page a visitor can open with no login, the ones with a test of their own in spec 12 included. */
export const GUEST_PAGES: ReturnType<typeof pagesOf> = [
  ...OWN_TEST.map((route) => ({ route, ...OWN_ADDRESS[route] })),
  ...pagesOf("guest"),
];

/** The site's own reads that have not been answered yet. Call it before the page opens. */
export function openReads(page: Page): () => string[] {
  const waiting = new Set<Request>();
  page.on("request", (r) => {
    if (r.method() === "GET" && new URL(r.url()).pathname.startsWith("/api/")) waiting.add(r);
  });
  const answered = (r: Request) => void waiting.delete(r);
  page.on("requestfinished", answered);
  page.on("requestfailed", answered);
  return () => [...waiting].map((r) => new URL(r.url()).pathname);
}

/**
 * The loaded page: no read is out (a list with no loader of its own says «אין»
 * until its answer comes), no skeleton is drawn, and no «did not load» box.
 */
export async function expectLoaded(page: Page, reads: () => string[], target: string): Promise<void> {
  await expect(page.locator('[aria-busy="true"]:visible'), `${target} finishes loading`).toHaveCount(0);
  await expect(page.locator(".skeleton-box:visible, [data-route-loader]:visible"), `${target} draws no skeleton`).toHaveCount(0);
  await expect.poll(reads, { message: `${target}: every read is answered` }).toEqual([]);
  await expect(page.locator('[data-testid$="load-error"]:visible'), `${target} loaded, it does not say it failed`).toHaveCount(0);
}

/** The heading of app/[locale]/error.js. */
export const crashHeading = (locale: "he" | "en"): string => (locale === "en" ? en : he).errors.boundary.heading;

/**
 * The page that was asked for: a 200 with a heading is also what a redirect to
 * another page and the site's own crash screen give, and their controls fit.
 */
export async function expectAsked(page: Page, target: string, lands?: string): Promise<void> {
  const locale = target.startsWith("/en/") || target === "/en" ? "en" : "he";
  const prefix = locale === "en" ? "/en" : "";
  const [, businessId] = /^\/producer\/([0-9a-f-]{36})$/.exec(target.slice(prefix.length)) ?? [];
  // A business page moves to the business's own short address: that one, no other.
  const business = businessId ? await (await page.request.get(`/api/producers/${businessId}`)).json() : null;
  const asked = (lands && `${prefix}${lands}`) ?? (business?.slug ? `${prefix}/${business.slug}` : new URL(target, page.url()).pathname);
  const plain = (address: string) => decodeURI(address).replace(/(.)\/$/, "$1"); // «/en/» opens «/en»
  await expect.poll(() => plain(new URL(page.url()).pathname), { message: `${target} stays on its own address` }).toBe(plain(asked));
  await expect(page.getByRole("heading", { name: crashHeading(locale) }), `${target} did not crash`).toHaveCount(0);
  expect(rawKeys(await page.locator("body").innerText()), `${target} shows words, not the name of a missing message`).toEqual([]);
}

/** Two PRs can each be right and leave a page asking for a message the other one moved (/join/compare, 25/12). */
function rawKeys(text: string): string[] {
  return (text.match(/(?<![\w./@-])[a-z]\w*(?:\.\w+)+/g) ?? []).filter((word) => Object.hasOwn(he, word.split(".")[0]));
}

/**
 * Opens the page and refuses one that is not whole: another address, the crash
 * screen, or a read the server refused. Its rows were never drawn, so whatever
 * is measured next would pass on what is missing.
 */
export async function openWhole(page: Page, target: string, lands?: string): Promise<void> {
  const reads = openReads(page);
  const failed = watchFailedReads(page, new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000").origin);
  const res = await page.goto(target);
  expect(res?.status(), `${target} answers 200`).toBe(200);
  await expect(page.locator("h1, h2").filter({ visible: true }).first()).toBeVisible();
  await expectLoaded(page, reads, target);
  await expectAsked(page, target, lands);
  expect(failed, `control: every read answered on ${target}`).toEqual([]);
}

/** The address to open: fixed, made for this run (EXAMPLE_PAGES), or built from the first stable row of a feed. */
export async function resolvePath(page: Page, entry: ScanEntry): Promise<string> {
  if (!entry.api || !entry.href) {
    const address = entry.path ?? ("details" in entry ? EXAMPLE_LINKS[entry.route] : undefined) ?? entry.route;
    // «/c/[token]» opened as it is written shows «the link is not valid».
    expect(address, `${entry.route} has an address: a path in axe-routes.ts, or a line of backend/scripts/example_links.py`).not.toContain("[");
    return address;
  }
  const res = await page.request.get(entry.api);
  expect(res.ok(), `GET ${entry.api} must respond 2xx`).toBeTruthy();
  const rows = stableCatalog((await res.json()) as Array<{ id: string }>);
  expect(rows.length, `${entry.api} has a row to open`).toBeGreaterThan(0);
  return entry.href([...rows].sort((a, b) => String(a.id).localeCompare(String(b.id)))[0]);
}

/**
 * A run longer than the 15-minute access token (the burn-in opens every page
 * three times on two sizes) used to refresh the session in every test, passed
 * the 30-a-minute limit of /auth/refresh, and two admin pages never drew their
 * title (23/12/2026, run 51414047865). So a refreshed session is kept for the
 * next tests of this worker: the token and the cookies only, nothing else a
 * page stored.
 */
type SessionState = Awaited<ReturnType<ReturnType<Page["context"]>["storageState"]>>;
const refreshed: Partial<Record<SignedInRole, SessionState>> = {};

const fixtureOf = (role: SignedInRole) => `e2e/.auth/${role}.json`;

const tokenOf = (state: SessionState) =>
  state.origins.flatMap((o) => o.localStorage).find((item) => item.name === "token")?.value;

/** The storageState of a role: the one an earlier test refreshed, else the file. */
export const sessionOf = (role: SignedInRole): SessionState | string => refreshed[role] ?? fixtureOf(role);

/** Call at the end of a signed-in test. */
export async function keepRefreshedSession(page: Page, role: SignedInRole): Promise<void> {
  const before = refreshed[role] ?? (JSON.parse(fs.readFileSync(fixtureOf(role), "utf8")) as SessionState);
  const now = await page.context().storageState();
  const token = tokenOf(now);
  if (!token || token === tokenOf(before)) return;
  refreshed[role] = {
    cookies: now.cookies,
    origins: before.origins.map((o) => ({
      ...o,
      localStorage: o.localStorage.map((item) => (item.name === "token" ? { ...item, value: token } : item)),
    })),
  };
}

const PASSWORD_ENV: Record<SignedInRole, string> = {
  producer: "DEMO_OWNER_PASSWORD",
  admin: "DEMO_ADMIN_PASSWORD",
  consumer: "DEMO_CONSUMER_PASSWORD",
};
export const SIGNED_IN_ROLES = Object.keys(PASSWORD_ENV) as SignedInRole[];

/**
 * Why a role's tests cannot run here, or null.
 * REUSES: flows/25-role-reachability.spec.ts skipUnlessProvisioned: only when
 * the fixture is missing AND the password is unset, so a set password with a
 * missing fixture still fails loud.
 */
export function notProvisioned(role: SignedInRole): string | null {
  const missing = !fs.existsSync(path.join(__dirname, "..", ".auth", `${role}.json`));
  return missing && !process.env[PASSWORD_ENV[role]]
    ? `no ${fixtureOf(role)} and ${PASSWORD_ENV[role]} is unset: global-setup provisions no ${role} login here`
    : null;
}

/**
 * For a spec too long to open every page on a PR: in CI only the nightly (or a
 * manual run) opens pages, one seventh of them a night, by the date. The order
 * moves one day every week, because the nightly is skipped while staging has
 * not changed: a weekday that is always quiet would otherwise leave the same
 * pages out every week. Locally all of them run. One counter per spec file; call
 * the result once per page, then ask inside the test.
 */
const NIGHTLY = ["schedule", "workflow_dispatch"].includes(process.env.GITHUB_EVENT_NAME ?? "");
const DAYS = 7;
const DAY_MS = 86_400_000;
export const NOT_TONIGHT = "in CI: nightly, one seventh of the pages a night";
export function pageTurns(shift: () => number = () => 0): () => () => boolean {
  let pages = 0;
  return () => {
    pages += 1;
    const mine = pages % DAYS;
    return () => {
      const day = Math.floor(Date.now() / DAY_MS) + shift();
      return !process.env.CI || (NIGHTLY && (day + Math.floor(day / DAYS)) % DAYS === mine);
    };
  };
}
