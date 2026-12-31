import fs from "node:fs";
import path from "node:path";
import { expect, type Locator, type Page, type Request, type Response } from "@playwright/test";
import { expectLoaded, openReads } from "./_every-page";
import type { FormEntry, UploadEntry } from "../form-list";

/**
 * Module:   _form-check
 * Purpose:  Send one form four ways, as a person would, and say what the person
 *           was told: empty, with mistakes, right while the server fails, and
 *           right again (saved, and there after a reload).
 * How:      after each press it waits for an answer the person can both see and
 *           hear: words that appeared in a live region (role=alert, status,
 *           aria-live), or the focus on a wrong field whose message is tied to
 *           it, or the browser's own bubble, or a move to another page.
 * Does NOT: judge the wording, or press the other buttons of the form.
 * Blind to: words a live region said a second time without changing, and a
 *           message that is right on one field and wrong on another.
 * Related:  97-every-form.spec.ts · ../form-list.ts (the forms)
 * History:  MEH-4467 (creation).
 */

type Round = {
  /** What the person was told, or null when nothing was both seen and announced. */
  said: string | null;
  /** New words on the screen that no live region said, for the failure text. */
  silent: string;
  /** Each write that left, with the answer's status. */
  writes: string[];
  /** Keys it sent that the server's schema does not name: it answers 200 and drops them. */
  dropped: string[];
  /** The send button was locked, so nothing could be pressed. */
  locked: boolean;
  /** This round was not sent, and the entry says why. */
  skipped?: true;
  /** Fields that lost what was typed. */
  lost: string[];
};
export type Rounds = { empty: Round; mistakes: Round; offline: Round; ended: Round; failed: Round; saved: Round & { gone: string[] } };
/** What a write meets: a server that fails, no network, or a session that ended while the form was open. */
type Trouble = "server" | "offline" | "session";

/** What the page sends by itself, not the form: counts, «the business saw the order» (MEH-4858), and the workshop
 * form's check of its text while she types, which saves nothing. That check met the round's trouble before the press
 * on send, and «sign in again» then covered the button (nightly run 52879409562). */
const COUNTERS = /\/(experiences\/validate|product-orders\/seen|view|contact-click|whatsapp-click|item-click|search-impressions|web-vitals|csp-report|client-error|refresh|check-password)$/;
const FIELDS = "input:not([type=hidden]):not([type=file]):not([type=search]), textarea, select";
const SAY = "[role=alert], [role=status], [aria-live=polite], [aria-live=assertive]";
/** Long enough for a slow answer and a toast; a form that says nothing costs this once. */
const ANSWER_MS = 6000;
/** A form that asks something first (is this password known?) sends its write a moment after the press. */
const SENDS_MS = 2000;

type Kind = "right" | "wrong" | "empty";

type Schema = { $ref?: string; properties?: Record<string, unknown>; anyOf?: Schema[]; allOf?: Schema[]; oneOf?: Schema[]; additionalProperties?: unknown };
type Operation = { requestBody?: { content?: Record<string, { schema?: Schema }> } };
type OpenApi = { paths: Record<string, Record<string, Operation>>; components: { schemas: Record<string, Schema> } };
const API = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "..", "backend", "openapi.json"), "utf8")) as OpenApi;

/** Every key a schema names, or null when it takes any key. */
function keysOf(schema: Schema | undefined): string[] | null {
  if (!schema) return null;
  if (schema.$ref) return keysOf(API.components.schemas[schema.$ref.split("/").at(-1)!]);
  const many = schema.anyOf ?? schema.allOf ?? schema.oneOf;
  if (many) {
    const all = many.map(keysOf).filter((k) => k !== null);
    return all.length > 0 ? all.flat() : null;
  }
  return schema.properties && !(schema.additionalProperties === true) ? Object.keys(schema.properties) : null;
}

/** The keys of a write's body that backend/openapi.json does not name for that route. */
function droppedKeys(method: string, address: string, body: unknown): string[] {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return [];
  const steps = address.replace(/^\/api(?=\/)/, "").split("/");
  const fits = (route: string) => {
    const own = route.replace(/^\/api(?=\/)/, "").split("/");
    return own.length === steps.length && own.every((step, i) => step === steps[i] || step.startsWith("{"));
  };
  // «/users/me» before «/users/{id}»: the route with the fewest parameters.
  const route = Object.keys(API.paths).filter((p) => fits(p) && API.paths[p][method.toLowerCase()]).sort((a, b) => a.split("{").length - b.split("{").length)[0];
  const known = route ? keysOf(API.paths[route][method.toLowerCase()].requestBody?.content?.["application/json"]?.schema) : null;
  return known ? Object.keys(body).filter((key) => !known.includes(key)) : [];
}

/** One word that is only in this run's values, so a reload can be searched for it. */
const markOf = (now = Date.now()) => `בדיקה של טופס ${"אבגדהוזחטי"[Math.floor(now / 1000) % 10]}${"כלמנסעפצקר"[Math.floor(now / 10_000) % 10]}${"שתאבגדהוזח"[Math.floor(now / 100_000) % 10]}, לא לפרסום`;

function valueFor(field: { type: string; words: string; mode: string }, kind: Kind, mark: string): string {
  if (kind === "empty") return "";
  const right = kind === "right";
  const { type, words, mode } = field;
  if (type === "email") return right ? `form-check-${Date.now()}@example.com` : "form-check@";
  if (type === "tel" || /phone|טלפון|whatsapp|וואטסאפ/i.test(words)) return right ? "0501234567" : "12";
  if (type === "url" || /https?:|website|link|url|קישור/i.test(words)) return right ? "https://example.com/form-check" : "http//x";
  // The server takes a username only (backend/app/schemas/schemas.py `_normalize_instagram`).
  if (/instagram|אינסטגרם/i.test(words)) return right ? "form_check" : "לא שם משתמש";
  if (type === "password") return right ? "Form-check-12345!" : "1";
  if (type === "date" || type === "datetime-local") {
    const day = new Date(Date.now() + (right ? 30 : -400) * 86_400_000).toISOString().slice(0, 10);
    return type === "date" ? day : `${day}T10:00`;
  }
  if (type === "time") return "10:00";
  if (type === "number" || /numeric|decimal/.test(mode)) return right ? "17" : "-5";
  return mark; // any words will do here, so there is no wrong value; `fill` leaves one empty
}

const isWrite = (r: Request) => {
  const { pathname } = new URL(r.url());
  return r.method() !== "GET" && pathname.startsWith("/api/") && !COUNTERS.test(pathname);
};

const bodyOf = (r: Request): unknown => {
  try {
    return r.postDataJSON();
  } catch {
    return null; // an uploaded file
  }
};

class FormOnPage {
  private readonly reads: () => string[];
  private readonly answers: Response[] = [];
  private failing: Trouble | false = false;
  private fills = 0;
  /** The menu the last step opened. */
  private menu: Locator | null = null;
  /** Fields the last wrong round really filled wrong. */
  wrongs = 0;
  private out = 0;
  private cut = 0;

  constructor(private readonly page: Page, private readonly entry: FormEntry, private readonly path: string, private readonly mark: string) {
    this.reads = openReads(page);
    page.on("dialog", (d) => void d.accept().catch(() => {}));
    page.on("request", (r) => void (isWrite(r) && (this.out += 1)));
    page.on("requestfailed", (r) => void (isWrite(r) && (this.cut += 1)));
    page.on("response", (r) => void (isWrite(r.request()) && this.answers.push(r)));
  }

  async prepare(): Promise<void> {
    await this.page.addInitScript(() => {
      localStorage.setItem("cookieConsent", "essential");
      window.open = () => null;
    });
    await this.page.route("**/api/**", (route) => {
      const { failing } = this;
      const write = isWrite(route.request());
      if (failing === "offline") return route.abort("internetdisconnected");
      if (failing === "session" && (write || route.request().url().includes("/auth/refresh"))) return route.fulfill({ status: 401, json: { detail: "אסימון לא תקין" } });
      return failing === "server" && write ? route.fulfill({ status: 500, contentType: "text/plain", body: "Internal Server Error" }) : route.fallback();
    });
  }

  /** She signs in again over the form (components/auth/SignInAgain.jsx). The answer is made up: a real one for each form would meet the limit on sign-ins.
   * @returns what is no longer in the form */
  async signInAgain(token: string, typed: Map<Locator, string>): Promise<string[]> {
    // The ended session stays ended until she is in: renewed, its cookie would no longer fit the token given back below.
    const cover = this.page.getByTestId("sign-in-again");
    if (!(await cover.waitFor({ timeout: ANSWER_MS }).then(() => true, () => false))) return ["the whole form: «sign in again» did not open"];
    await this.page.route("**/api/auth/login", (route) => route.fulfill({ json: { access_token: token, token_type: "bearer" } }), { times: 1 });
    await cover.locator("#again-email").fill("form-check@example.com");
    await cover.locator("#again-password").fill("form-check");
    await cover.getByTestId("again-submit").click();
    if (!(await cover.waitFor({ state: "detached", timeout: ANSWER_MS }).then(() => true, () => false))) return [`the whole form: «sign in again» did not close: ${(await cover.innerText().catch(() => "")).replace(/\s+/g, " ")}`];
    this.failing = false;
    return this.page.evaluate(inPage.missing, [...typed.values()].filter(Boolean));
  }

  /** An address that differs only after its # is not loaded again by itself. */
  private async fresh(address: string): Promise<void> {
    this.failing = false;
    await this.page.goto("about:blank");
    await this.page.goto(address);
  }

  /** The part of the page in front: the top dialog, else the page. */
  private async front(): Promise<Locator> {
    const dialogs = this.page.locator("[role=dialog]:visible, [role=alertdialog]:visible, dialog[open]:visible, [role=menu]:visible");
    if ((await dialogs.count()) > 0) return dialogs.last();
    return this.entry.chrome ? this.page.locator("body") : this.page.locator("main:visible").last();
  }

  /** A button by its test id, or by its name (the whole name first). */
  private async button(name: string): Promise<Locator> {
    const front = await this.front();
    if (name.endsWith(" last")) return front.getByTestId(name.slice(1, -5)).getByRole("radio").filter({ visible: true }).last();
    if (name.startsWith("#")) return front.getByTestId(name.slice(1)).filter({ visible: true }).first();
    const kinds = front.locator("button, [role=button], [role=tab], [role=radio], [role=switch], summary, a, label").filter({ visible: true });
    const whole = kinds.and(this.page.getByText(name, { exact: true }).or(this.page.getByLabel(name, { exact: true })));
    return (await whole.count()) > 0 ? whole.first() : kinds.filter({ hasText: name }).or(kinds.and(this.page.getByLabel(name))).first();
  }

  /** One step: a press on a button, or «field=words» typed into the field whose id, test id or label holds the name. */
  private async step(written: string, enter = true): Promise<void> {
    const maybe = written.startsWith("?");
    const [name, words] = written.slice(maybe ? 1 : 0).split("=");
    if (words !== undefined) {
      const front = await this.front();
      const field = front.locator(`[id*="${name}"], [data-testid*="${name}"], [aria-label*="${name}"]`).and(front.locator("input, textarea")).or(front.getByLabel(name)).filter({ visible: true }).first();
      await field.fill(words);
      if (enter) await field.press("Enter"); // inside the form, Enter would send it
      return;
    }
    const [list, option] = name.split(":"); // «its-test-id:value» picks from a list
    if (/^[a-z-]+$/.test(option ?? "")) {
      await (await this.front()).getByTestId(list).selectOption(option);
      return;
    }
    let button = await this.button(name);
    // Looked for again each time: a menu or a window that opens late is a new place to look in.
    const appears = (timeout: number) =>
      expect.poll(async () => (button = await this.button(name)).isVisible(), { timeout, intervals: [100] }).toBe(true).then(() => true, () => false);
    // What the last press opened is given a moment first: a scroll would close a menu.
    if (!(await appears(maybe ? 3000 : 1000)) && maybe) return;
    // A menu closes on any scroll, also one the page made while it settled: it is opened again.
    const { menu } = this;
    for (let again = 0; menu && again < 4 && !(await button.isVisible()); again += 1) {
      if ((await menu.getAttribute("aria-expanded").catch(() => null)) !== "true") await menu.click();
      await appears(1000);
    }
    // Parts far down a page are drawn when they come near the screen.
    for (let screens = 0; screens < 12 && !(await button.isVisible()); screens += 1) {
      // eslint-disable-next-line e2e-sticky/no-bare-wheel -- the spec runs in the mobile Chromium project only, and the end of the page is a fine place to stop
      await this.page.mouse.wheel(0, 800);
      await appears(400);
    }
    await expect(button, `«${name}» is on the page`).toBeVisible();
    // A list that is read again draws its rows anew, and the button with them.
    await expect(() => button.scrollIntoViewIfNeeded({ timeout: 2000 })).toPass({ timeout: ANSWER_MS });
    // A menu closes when the page scrolls, so the page stands still before the press.
    let top = Number.NaN;
    await expect.poll(async () => {
      const [last, now] = [top, await this.page.evaluate(() => scrollY)];
      top = now;
      return now === last;
    }).toBe(true);
    this.menu = (await button.getAttribute("aria-haspopup")) === "menu" ? button : null;
    await button.click();
  }

  async open(): Promise<void> {
    await this.fresh(this.path);
    await expectLoaded(this.page, this.reads, this.path);
    if (this.entry.role !== "guest") expect(this.page.url(), "control: the page itself, not the sign-in page").not.toContain("/login");
    for (const step of this.entry.open ?? []) {
      await this.step(step);
      await expect.poll(this.reads, { message: `${this.path}: every read is answered` }).toEqual([]);
    }
    await expect(await this.button(this.entry.send), `the send button «${this.entry.send}» is on the page`).toBeVisible();
  }

  /** The page with the photo field on it; there may be no send button there. */
  async openUpload(): Promise<void> {
    await this.fresh(this.path);
    await expectLoaded(this.page, this.reads, this.path);
    for (const step of this.entry.open ?? []) await this.step(step);
  }

  /** The file field: hidden behind a button that opens the phone's gallery. */
  async fileField(name?: string): Promise<Locator> {
    const front = await this.front();
    const all = front.locator("input[type=file]");
    const field = (name ? all.and(front.locator(`[data-testid$="${name}"], [id="${name}"]`)) : all.and(front.locator('[accept="image/*"]:not([data-testid])'))).first();
    await expect(field, "the photo field is on the page").toBeAttached();
    await expect(field).toBeEnabled();
    // A person has the button that opens the gallery in front of them.
    await field.evaluate((el: HTMLInputElement) => (el.labels?.[0] ?? el.parentElement)?.scrollIntoView({ block: "center" }));
    return field;
  }

  /** The form: what holds the send button and at least one field. */
  private async form(): Promise<Locator> {
    const send = await this.button(this.entry.send);
    const own = send.locator("xpath=ancestor::*[self::form or self::fieldset][1]"); // a part with its own send button sits in the product's form
    if ((await own.count()) > 0) {
      // By its place on the page: a field found through its form is looked up on every step, and through the
      // send button's name each look-up reads the whole page. With the 82 fields of the admin's business form
      // that was most of the test's time (MEH-4883).
      const place = await own.evaluate((el) => [...document.querySelectorAll("form, fieldset")].indexOf(el));
      return this.page.locator("form, fieldset").nth(place);
    }
    const near = send.locator("xpath=ancestor::*[.//input or .//textarea or .//select][1]");
    return (await near.count()) > 0 ? near : this.front();
  }

  /** Fill every field a person can type in. Returns what was typed, to see later that it is still there. */
  async fill(kind: Kind): Promise<Map<Locator, string>> {
    const typed = new Map<Locator, string>();
    const form = await this.form();
    const wrongCanBe = kind === "wrong" && (await form.locator("[type=email], [type=tel], [type=url], [type=number], [type=password], [inputmode=numeric], [inputmode=decimal]").filter({ visible: true }).count()) > 0;
    let blank = kind === "wrong" && !wrongCanBe;
    this.wrongs = wrongCanBe ? 1 : 0;
    let [words, times, days] = [0, 0, 0];
    // Each field gets a mark of its own. By its place among the visible ones, every step measured all of
    // them again: the 82 of the admin's business form took 84 to 90 of the test's 90 seconds (MEH-4883).
    const marks = await form.locator(FIELDS).filter({ visible: true }).evaluateAll((all, round) => all.map((el, i) => {
      el.setAttribute("data-form-check", `${round}-${i}`);
      return `${round}-${i}`;
    }), ++this.fills);
    for (const mark of marks) {
      const field = this.page.locator(`[data-form-check="${mark}"]`);
      const about = await field.evaluate((el: HTMLInputElement | HTMLSelectElement) => ({
        open: el.checkVisibility({ visibilityProperty: true }) && !el.matches(":disabled, :read-only:not(select, [type=checkbox], [type=radio])"),
        type: el instanceof HTMLSelectElement ? "select" : el.type,
        mode: el.inputMode,
        checked: el instanceof HTMLInputElement && el.checked,
        required: el.required || el.ariaRequired === "true",
        words: [el.id, el.name, el.dataset.testid, el.getAttribute("aria-label"), el.labels?.[0]?.innerText, el.getAttribute("placeholder")].filter(Boolean).join(" "),
        max: el instanceof HTMLInputElement ? el.maxLength : -1,
        options: el instanceof HTMLSelectElement ? [...el.options].filter((o) => !o.disabled).map((o) => o.value) : [],
      }), undefined, { timeout: 1000 }).catch(() => null);
      if (!about?.open) continue; // a choice above may have closed it since
      const given = Object.entries(this.entry.values ?? {}).find(([key]) => about.words.includes(key))?.[1];
      const own = /^DEMO_\w+_PASSWORD$/.test(given ?? "") ? (process.env[given!] ?? "") : given;
      if (about.type === "radio") continue;
      if (about.type === "checkbox") {
        // eslint-disable-next-line playwright/no-force-option -- our tick boxes are drawn over a hidden input
        if (kind === "right" && about.required && !about.checked) await field.check({ force: true });
        // eslint-disable-next-line playwright/no-force-option -- our tick boxes are drawn over a hidden input
        if (kind === "empty" && about.required && about.checked) await field.uncheck({ force: true });
        continue;
      }
      if (about.type === "select") {
        const real = about.options.filter((o) => o !== "");
        const hours = real.every((o) => /^\d\d(:\d\d)?$/.test(o)) && real.length >= 20; // hours, not minutes
        const value = kind === "empty" ? about.options.find((o) => o === "") : (own !== undefined && about.options.includes(own) ? own : (hours ? real[(8 + 2 * (times++ % 4)) % real.length] : real[0]));
        if (value !== undefined) await field.selectOption(value);
        continue;
      }
      let value = kind === "right" && own !== undefined ? own : valueFor(about, kind, this.mark);
      if (blank && about.required) {
        blank = false;
        this.wrongs = 1;
        value = " ";
      }
      // Each field its own words, so a lost one is named; the wrong round its own too, so the right one is a change.
      if (value === this.mark) value = `${this.mark} ${kind === "wrong" ? "ט" : ""}${++words}`;
      if (about.type === "time") value = `${10 + 2 * (times++ % 4)}:00`; // an end after its start, for a week of days
      if (about.max > 0) value = value.slice(0, about.max);
      await field.fill(value);
      if (kind === "right") typed.set(field, await field.inputValue());
    }
    // ui/DateField: a button that opens a calendar. Next month, the 10th; the next field, the 11th.
    if (kind === "right") {
      for (const day of await form.locator("button[data-value][aria-haspopup=dialog]:enabled").filter({ visible: true }).all()) {
        await day.click();
        const calendar = this.page.getByRole("dialog").last();
        const next = calendar.locator(".rdp-button_next, button[aria-label*='הבא']").first();
        const open = calendar.getByRole("gridcell").getByRole("button", { disabled: false });
        // A payment's day is never in the future: the first day that can be picked.
        if (await next.isEnabled()) await next.click().then(() => open.filter({ hasText: new RegExp(`^${10 + days++}$`) }).first().click());
        else await open.first().click();
      }
    }
    if (kind === "right") for (const choice of this.entry.choose ?? []) await this.step(choice, false);
    // Its place would name another form if one opened or closed above it, and what was typed would be read from there.
    expect(String(await this.form()), "the form is at the place its fields were found by").toBe(String(form));
    // Read at the end: a date picked in the calendar replaced the one typed in its field.
    for (const field of typed.keys()) {
      const value = await field.inputValue({ timeout: 500 }).catch(() => "");
      if (value) typed.set(field, value);
      else typed.delete(field);
    }
    return typed;
  }

  /** Press send and wait for an answer that is both seen and announced. */
  async send({ failing = false, right = false, typed = new Map(), pick }: { failing?: Trouble | false; right?: boolean; typed?: Map<Locator, string>; pick?: () => Promise<void> } = {}): Promise<Round> {
    this.failing = failing;
    this.answers.length = 0;
    this.out = 0;
    this.cut = 0;
    const button = pick ? this.page.locator("body") : await this.button(this.entry.send);
    // For a moment after the page opens the button waits for the session; that is not a lock.
    if (!(await expect(button).toBeEnabled({ timeout: 2000 }).then(() => true, () => false))) {
      // A locked button is fine when a marked field says, in words on the screen, what is wrong.
      await this.page.keyboard.press("Tab");
      const why = await this.page.evaluate(inPage.reason);
      return { said: why, silent: "", writes: [], dropped: [], locked: true, lost: [] };
    }
    const before = await this.page.evaluate(inPage.look, SAY);
    const address = this.page.url();
    await (pick ?? (() => button.click()))();
    let said: string | null = null;
    let silent = "";
    const pressed = Date.now();
    const look = async () => {
      // While a write is out the page has not answered yet; a right form gets time to send one.
      if (this.out > this.answers.length + this.cut || (right && this.out === 0 && Date.now() - pressed < SENDS_MS)) return null;
      if (this.page.url() !== address) return (said = `moved to ${new URL(this.page.url()).pathname}`);
      const now = await this.page.evaluate(inPage.answer, [SAY, before] as const).catch(() => null); // the page is leaving
      said = now?.said ?? null;
      silent = now?.silent ?? "";
      return said;
    };
    // No answer is a result here, not an error: the spec says what it means.
    await expect.poll(look, { timeout: ANSWER_MS }).not.toBeNull().catch(() => {});
    const lost: string[] = [];
    // Ended session: «sign in again» is the window in front now, so signInAgain looks for the words after it.
    for (const [field, value] of failing === "session" ? [] : typed) {
      if (failing && (await field.inputValue({ timeout: 500 }).catch(() => "")) !== value) lost.push(value);
    }
    const writes = this.answers.map((r) => `${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`);
    const dropped = this.answers.flatMap((r) => droppedKeys(r.request().method(), new URL(r.url()).pathname, bodyOf(r.request())));
    return { said, silent, writes, dropped: [...new Set(dropped)], locked: false, lost };
  }

  /** What was typed and is not there after a reload. Shown on another page, one value there is enough. */
  async gone(typed: Map<Locator, string>): Promise<string[]> {
    const values = [...new Set(typed.values())].filter(Boolean);
    const { seenAt, at } = this.entry;
    await this.fresh(seenAt && seenAt !== at ? seenAt : this.path); // «at» of a page with an id is a route, not an address
    await expectLoaded(this.page, this.reads, this.path);
    for (const step of this.entry.seenAt ? (this.entry.again ?? []) : (this.entry.again ?? this.entry.open ?? [])) await this.step(step);
    const missing = async () => {
      const left = await this.page.evaluate(inPage.missing, values);
      return this.entry.seenAt && left.length < values.length ? [] : left;
    };
    await expect.poll(missing, { timeout: ANSWER_MS }).toEqual([]).catch(() => {});
    return missing();
  }
}

/** What runs in the page. */
const inPage = {
  look: (say: string) => ({
    said: [...document.querySelectorAll<HTMLElement>(say)].map((el) => el.innerText.trim()),
    lines: document.body.innerText.split("\n").map((l) => l.trim()),
    focus: (document.activeElement as HTMLElement | null)?.innerText?.trim() ?? "",
  }),
  answer: ([say, before]: readonly [string, { said: string[]; lines: string[]; focus: string }]) => {
    const seen = (el: Element | null) => {
      if (!el || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
      const r = el.getBoundingClientRect();
      return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < document.documentElement.clientWidth;
    };
    const wordsSeen = (text: string) => {
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const first = text.split("\n")[0].trim();
      while (walk.nextNode()) if (first && walk.currentNode.textContent?.trim().includes(first) && seen(walk.currentNode.parentElement)) return true;
      return false;
    };
    const lines = document.body.innerText.split("\n").map((l) => l.trim()).filter((l) => l && !before.lines.includes(l));
    const result = (said: string | null) => ({ said, silent: lines.join(" / ").slice(0, 300) });
    for (const el of document.querySelectorAll<HTMLElement>(say)) {
      const text = el.innerText.trim();
      // «0/300» under a text box is a counter, not an answer.
      if (text && !/^[\d\s/]+$/.test(text) && !before.said.includes(text) && wordsSeen(text)) return result(text.slice(0, 200));
    }
    const at = document.activeElement as HTMLInputElement | null;
    if (at) {
      const invalid = at.matches("[aria-invalid=true]");
      const ids = `${at.getAttribute("aria-describedby") ?? ""} ${at.getAttribute("aria-errormessage") ?? ""}`.split(/\s+/).filter(Boolean);
      const tied = ids.map((id) => document.getElementById(id)).find((el) => el?.innerText.trim() && seen(el) && (invalid || lines.some((l) => el.innerText.includes(l))));
      if (tied) return result(tied.innerText.trim().slice(0, 200));
    }
    // The focus on words that were not there before is read out: a «thank you» that replaced the form.
    const words = at?.innerText?.trim();
    if (at && at !== document.body && at.matches("[tabindex='-1']") && words && !before.focus.includes(words) && seen(at)) return result(words.slice(0, 200));
    if (at?.form && !at.form.noValidate && at.validity && !at.validity.valid && at.validationMessage) return result(`the browser: ${at.validationMessage}`);
    return result(null);
  },
  reason: () => {
    for (const field of document.querySelectorAll("[aria-invalid=true]")) {
      const ids = `${field.getAttribute("aria-describedby") ?? ""} ${field.getAttribute("aria-errormessage") ?? ""}`.split(/\s+/).filter(Boolean);
      const words = ids.map((id) => document.getElementById(id)).find((el) => el?.innerText.trim() && el.checkVisibility());
      if (words) return words.innerText.trim().slice(0, 200);
    }
    return null;
  },
  missing: (values: string[]) => {
    const held = [...document.querySelectorAll<HTMLInputElement>("input, textarea, select")].map((el) => el.value);
    // A date is shown as a person writes it: 2027-01-10 is «10.1.2027», «10/01» or «10.1».
    const shown = (v: string) => {
      const [, month, day] = /^\d{4}-(\d\d)-(\d\d)$/.exec(v) ?? [];
      return document.body.innerText.includes(v) || (!!day && new RegExp(`(^|\\D)0?${Number(day)}[./]0?${Number(month)}(\\D|$)`).test(document.body.innerText));
    };
    return values.filter((v) => !held.includes(v) && !shown(v));
  },
};

/** Each place that takes a photo is given a file that is not one, then a photo while the server fails, with no network, and one that works. */
export type PhotoRounds = { wrong: Round; failed: Round; offline: Round; works: Round | null; shown: boolean };

/** One green dot: the smallest photo a browser can draw and shrink. */
const PHOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const HOSTED = "https://res.cloudinary.com/demo/image/upload/v1/form-check-photo.jpg";

export async function givePhotos(page: Page, entry: UploadEntry, path: string): Promise<PhotoRounds> {
  const form = new FormOnPage(page, { ...entry, send: "" }, path, markOf());
  await form.prepare();
  const give = async (name: string, mimeType: string, buffer: Buffer, failing: Trouble | false, photo = mimeType === "image/png") => {
    await form.openUpload();
    const field = await form.fileField(entry.input);
    return form.send({
      failing,
      right: photo,
      pick: async () => {
        await field.setInputFiles({ name, mimeType, buffer });
        // Some places show the photo first and ask.
        if (photo && entry.confirm) await page.getByRole("dialog").getByRole("button", { name: entry.confirm }).click();
      },
    });
  };
  const wrong = await give("form-check.txt", "text/plain", Buffer.from("not a photo"), false);
  const failed = await give("form-check.png", "image/png", PHOTO, "server");
  const offline = await give("form-check.png", "image/png", PHOTO, "offline");
  if (entry.onlyRefusals) return { wrong, failed, offline, works: null, shown: true };
  await page.route("**/api/upload/**", (route) => route.fulfill({ json: { url: HOSTED } }));
  // The picture is on a server this computer does not have, and some fields take back one that did not load.
  await page.route(/form-check-photo/, (route) => route.fulfill({ contentType: "image/png", body: PHOTO }));
  const works = await give("form-check.png", "image/png", PHOTO, false);
  const shown = await page.locator('img[src*="form-check-photo"]').first().waitFor({ state: "attached", timeout: ANSWER_MS }).then(() => true, () => false);
  return { wrong, failed, offline, works, shown: shown || (entry.saysSo === true && works.said !== null) };
}

export function photoFaults({ wrong, failed, offline, works, shown }: PhotoRounds): string[] {
  const rounds = [["a file that is not a photo", wrong], ["the server failed", failed], ["no network", offline]] as const;
  const quiet = rounds.filter(([, r]) => !r.said).map(([name, r]) => `${name}: nothing announced; new on the screen: «${r.silent}»`);
  const foreign = rounds.filter(([, r]) => r.said && !/[א-ת]/.test(r.said)).map(([name, r]) => `${name}: the message is not in Hebrew: ${r.said}`);
  const accepted = wrong.writes.some((w) => / 2\d\d$/.test(w)) ? [`a file that is not a photo was accepted (${wrong.writes.join(", ")})`] : [];
  const notSent = failed.writes.length === 0 ? ["the photo was not sent"] : [];
  return [...quiet, ...foreign, ...accepted, ...notSent, ...(works && !shown ? [`a photo that was uploaded is not shown (${works.writes.join(", ")}), told: ${works.said ?? works.silent}`] : [])];
}

const SKIPPED: Round = { said: null, silent: "", writes: [], dropped: [], locked: false, lost: [], skipped: true };

/** All four rounds. A form is opened anew for each, except that a failed send is repeated in place, as a person would. */
export async function sendFourWays(page: Page, entry: FormEntry, path: string): Promise<Rounds> {
  const form = new FormOnPage(page, entry, path, markOf());
  await form.prepare();
  let [empty, mistakes] = [SKIPPED, SKIPPED];
  if (!entry.complete) {
    await form.open();
    await form.fill("empty");
    empty = await form.send();
    await form.open();
    await form.fill("wrong");
    // Only free words, none of them required: there is no mistake to make in it, and it must not be sent twice.
    mistakes = form.wrongs > 0 ? await form.send() : empty;
  }
  await form.open();
  let typed = await form.fill("right");
  if (entry.noWrite) return { empty, mistakes, offline: SKIPPED, ended: SKIPPED, failed: SKIPPED, saved: { ...(await form.send({ right: true })), gone: [] } };
  const offline = await form.send({ failing: "offline", right: true, typed });
  let ended = SKIPPED;
  if (entry.role !== "guest") {
    // The session the server ends here is given back for the rounds that follow.
    const kept = await page.evaluate(() => ({ ...localStorage }));
    ended = await form.send({ failing: "session", right: true, typed });
    ended.lost.push(...(await form.signInAgain(kept.token, typed)));
    await page.evaluate((all) => Object.entries(all).forEach(([k, v]) => localStorage.setItem(k, v)), kept);
  }
  await form.open();
  typed = await form.fill("right");
  const failed = await form.send({ failing: "server", right: true, typed });
  if (entry.unsaved) return { empty, mistakes, offline, ended, failed, saved: { ...SKIPPED, gone: [] } };
  const saved = await form.send({ right: true });
  const gone = entry.notSeen ? [] : await form.gone(typed);
  return { empty, mistakes, offline, ended, failed, saved: { ...saved, gone } };
}

/** What is wrong with the rounds, one line each; an empty list is a good form. */
export function faults(entry: FormEntry, { empty, mistakes, offline, ended, failed, saved }: Rounds): string[] {
  const out: string[] = [];
  const told = (r: Round) => r.said ?? `nothing announced${r.silent ? `; on the screen only: «${r.silent}»` : ", nothing new on the screen"}`;
  const wrote = (r: Round) => r.writes.some((w) => / 2\d\d$/.test(w));
  // Sent in two parts, one of them refused: it was not saved, and the message says so.
  const refused = (r: Round) => r.writes.some((w) => / 4\d\d$/.test(w));
  for (const [name, round] of [["empty", empty], ["with mistakes", mistakes]] as const) {
    if (round.skipped) continue;
    if (round.locked) {
      if (!entry.locked && !round.said) out.push(`${name}: the send button is locked and does not say why`);
    } else if (!round.said) out.push(`${name}: ${told(round)}`);
    else if (wrote(round) && !refused(round) && !entry.optional) out.push(`${name}: it was saved (${round.writes.join(", ")}), told: ${round.said}`);
  }
  for (const [name, round] of Object.entries({ empty, mistakes, offline, ended, failed, saved })) {
    // «Request failed with status code 500»: the site speaks Hebrew.
    if (round.said && !/[א-ת]/.test(round.said) && !/^(moved to|the browser:)/.test(round.said)) out.push(`${name}: the message is not in Hebrew: ${round.said}`);
    if (round.said && /אסימון|Not authenticated/.test(round.said)) out.push(`${name}: a programmer's word for «sign in again»: ${round.said}`);
  }
  if (entry.noWrite) {
    if (!saved.said) out.push(`filled in: ${told(saved)}`);
  } else if (failed.locked) out.push("filled in: the send button stayed locked");
  else {
    if (!offline.said) out.push(`no network: ${told(offline)}`);
    if (offline.lost.length > 0) out.push(`no network: what was typed is gone: ${offline.lost.join(" · ")}`);
    if (!ended.skipped && !ended.said) out.push(`the session ended: ${told(ended)}`);
    if (ended.lost.length > 0) out.push(`the session ended and she signed in again: what was typed is gone: ${ended.lost.join(" · ")}`);
    if (failed.writes.length === 0) out.push(`filled in: nothing was sent, told: ${told(failed)}`);
    if (!failed.said) out.push(`the server failed: ${told(failed)}`);
    if (failed.lost.length > 0) out.push(`the server failed: what was typed is gone: ${failed.lost.join(" · ")}`);
    if (saved.skipped) return out;
    if (!wrote(saved)) out.push(`sent again: not saved (${saved.writes.join(", ") || "nothing was sent"}), told: ${told(saved)}`);
    else if (!saved.said) out.push(`saved: ${told(saved)}`);
    else if (saved.gone.length > 0) out.push(`saved, but after a reload it is not there: ${saved.gone.join(" · ")}`);
    if (failed.dropped.length > 0) out.push(`sent and dropped, the server's schema does not name: ${failed.dropped.join(", ")}`);
  }
  return out;
}
