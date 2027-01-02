import { expect, type Page, type Route } from "@playwright/test";
import { expectLoaded, openReads } from "./_every-page";
import { readLabels } from "./_label-faults";
import { openMenuCovered } from "./_state-checks";
import { readTextScale, scaleText } from "./_text-scale";

/**
 * Module:   _press-twice
 * Purpose:  Press every button a page shows twice, 25 ms apart, with every
 *           write held unanswered, and name each write that left twice. A
 *           finger that taps again on a slow network is one order, one message,
 *           one delete.
 * How:      a button that sends nothing may open something (a dialog, a menu, a
 *           closed row): what it opens is pressed too, down to `DEPTH`.
 * Does NOT: tap with a real finger (`_real-touch.ts` `rapidTaps` does, on the
 *           send buttons of flows/69).
 * Blind to: two DIFFERENT writes from one switch («on», then «off»), and a
 *           form whose required field `fillFields` left wrong: it sends nothing.
 *           A write that leaves late (a debounce, a delete that waits for its
 *           «ביטול» toast to close) is gone from view by then.
 *           It is dropped as the page leaves, so it never reaches the server.
 *           Of buttons alike in place, look and first word (the 61 towns' «הסר …»,
 *           a month's days) the first `ALIKE` are pressed.
 *           `writes` says what did leave, so a silent page can be told apart,
 *           and `missed` names a button that was seen once and not found again.
 * Related:  96-every-page-press-twice.spec.ts · _real-touch.ts (holdWrites)
 * History:  MEH-4467 (creation).
 */

/** Counters and beacons: they are sent per press on purpose, and change nothing the visitor owns. */
const COUNTERS = /\/(view|contact-click|whatsapp-click|item-click|search-impressions|web-vitals|csp-report|client-error)$/;
/** Reads that are sent as a POST, so that the token in them stays out of the address: they open the page. */
const POSTED_READS = /\/((producer-claim|staff-invites)\/preview|product-orders\/(status|handover-list))$/;
const GAP_MS = 25;
const DEPTH = 2;
const ALIKE = 3;
/** The same on every page, so pressed on the page that asks for it (`chrome: true`) and not 138 times. */
const CHROME = "footer, header:not(main header), nav:not(main nav), [data-testid^='owner-assistant']";

export type PressReport = {
  pressed: string[];
  writes: string[];
  doubled: string[];
  missed: string[];
  /** The windows (dialogs) a press opened, by test id or title id: which windows of the site a walk never saw. */
  windows: string[];
  /** How many times what a press opened was measured with 200% text. */
  measured: number;
  /** What a press opened that does not fit the screen with 200% text. */
  unfit: string[];
  /** In a window or a menu a press opened: something drawn over the menu, a label in two lines, an odd one in a row. */
  faults: string[];
};

type Answer = { status: number; contentType?: string; body: Buffer };

/** What a second press sends under a name of its own: the edge of an uploaded file's parts, an id made per press. */
const PER_PRESS = /-{2,}\w*FormBoundary\w+|[0-9a-f]{8}-[0-9a-f-]{27}/gi;

/**
 * Holds every write for good and lists it; answers a repeated read from the
 * first good answer (the 120-a-minute limit). Only the session's own refresh
 * goes through: a page whose token ran out would be pressed signed out.
 * `given` answers a read (by its path, whatever its query) without asking the server.
 */
export async function holdEveryWrite(page: Page, given: Record<string, string> = {}): Promise<string[]> {
  const sent: string[] = [];
  const reads = new Map<string, Answer>(Object.entries(given).map(([path, json]) => [path, { status: 200, contentType: "application/json", body: Buffer.from(json) }]));
  // A delete that waits for «ביטול» leaves when the page does (use-undo-delete.js),
  // and page.route does not see what a closing page sends: it deleted the recipe
  // that the next pages open. So the page itself sends nothing once it is leaving.
  await page.addInitScript(() => {
    let leaving = false;
    const stay = () => { leaving = true; };
    addEventListener("pagehide", stay, { capture: true });
    addEventListener("pageshow", () => { leaving = false; }, { capture: true });
    const send = window.fetch;
    window.fetch = (input, init) => {
      const method = init?.method ?? (input instanceof Request ? input.method : "GET");
      return (leaving || document.visibilityState === "hidden") && method.toUpperCase() !== "GET" ? new Promise<Response>(() => {}) : send(input, init);
    };
  });
  await page.route("**/api/**", async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") {
      if (url.pathname.endsWith("/auth/refresh") || POSTED_READS.test(url.pathname)) return route.continue();
      if (COUNTERS.test(url.pathname)) return route.fulfill({ status: 204, body: "" });
      sent.push(`${request.method()} ${url.pathname}${url.search} ${(request.postData() ?? "").replace(PER_PRESS, "#").slice(0, 200)}`.trim());
      return; // never answered: the moment that matters is while the first one is out
    }
    const key = url.pathname + url.search;
    let answer = reads.get(key) ?? (url.pathname in given ? reads.get(url.pathname) : null) ?? null;
    if (!answer) {
      answer = await route
        .fetch()
        .then(async (res) => ({ status: res.status(), contentType: res.headers()["content-type"], body: await res.body() }))
        .catch(() => null);
      if (!answer) return route.abort().catch(() => {}); // the page left before the answer
      if (answer.status < 300) reads.set(key, answer);
    }
    return route.fulfill(answer).catch(() => {});
  });
  return sent;
}

/** In the page: the top dialog when one is open, else the page; and give its empty fields a value a server would accept. */
const fillFields = () => {
  const open = [...document.querySelectorAll<HTMLElement>("[role=dialog], dialog[open]")].filter((d) => d.checkVisibility());
  const valueFor = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) => {
    if (el instanceof HTMLSelectElement) return [...el.options].find((o) => o.value && !o.disabled)?.value;
    const words = `${el.name} ${el.id} ${el.labels?.[0]?.innerText ?? ""}`;
    if (el.type === "tel" || /phone|טלפון/i.test(words)) return "0501234567";
    const byType: Record<string, string> = { email: "press-twice@example.com", number: "5", url: "https://example.com", password: "Press-twice-12345!" };
    return byType[el.type] ?? (/numeric|decimal/.test(el.inputMode) ? "5" : "בדיקה של לחיצה כפולה");
  };
  for (const el of (open.at(-1) ?? document).querySelectorAll<HTMLInputElement>("input, textarea, select")) {
    if (!el.checkVisibility() || el.disabled || el.readOnly || ["file", "hidden", "radio"].includes(el.type)) continue;
    // Words that match nothing would empty the list whose buttons are to be pressed.
    if (el.type === "search" || /search|filter|^q$|חיפוש|חפש|סינון/i.test(`${el.name} ${el.id} ${el.placeholder} ${el.ariaLabel} ${el.labels?.[0]?.innerText}`)) continue;
    if (el.type === "checkbox") {
      if (el.required && !el.checked) el.click();
      continue;
    }
    const value = el.value ? undefined : valueFor(el);
    if (value === undefined) continue;
    // The setter of the element's own class: React hears a change it did not make itself.
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    for (const type of ["input", "change"]) el.dispatchEvent(new Event(type, { bubbles: true }));
  }
};

/**
 * In the page: the buttons a finger can reach now (inside the top dialog when
 * one is open), named without numbers and ids so a list's rows count as one;
 * and press the one called `press`, `times` times.
 */
const buttons = async ([press, times, gap, skip, alike]: readonly [string | null, number, number, string, number]) => {
  const plain = (text: string) => text.trim().replace(/[0-9a-f-]{8,}/g, "#").replace(/[\d.,]+/g, "#").replace(/\s+/g, " ").slice(0, 40);
  const nameOf = (el: HTMLElement) => {
    const place = el.parentElement?.closest<HTMLElement>("[data-testid]")?.dataset.testid ?? "";
    return [plain(place), plain(el.dataset.testid ?? ""), plain(el.getAttribute("aria-label") || el.innerText || el.id)].join("|");
  };
  const open = [...document.querySelectorAll<HTMLElement>("[role=dialog], dialog[open]")].filter((d) => d.checkVisibility());
  const top = open.at(-1);
  const kinds = ["button", "[role=switch]", "[role=menuitem]", "[role=tab]", "[role=button]", "input[type=checkbox]"].map((k) => `${k}:not(:disabled)`).concat("summary");
  const inside = top ? kinds : ["main", "footer", "header", "nav", "[role=menu]"].flatMap((place) => kinds.map((k) => `${place} ${k}`));
  const found = new Map<string, HTMLElement>();
  const perKind = new Map<string, number>();
  for (const el of (top ?? document).querySelectorAll<HTMLElement>(inside.join())) {
    if (!el.checkVisibility({ visibilityProperty: true }) || el.closest(`[inert], [aria-hidden=true], .leaflet-container${skip}`)) continue;
    const name = nameOf(el);
    const [place, own, label] = name.split("|");
    const kind = [place, own.replace(/[א-ת].*/, ""), label.split(" ")[0], el.className].join("|");
    if (found.has(name) || (name !== press && (perKind.get(kind) ?? 0) >= alike)) continue;
    perKind.set(kind, (perKind.get(kind) ?? 0) + 1);
    found.set(name, el);
  }
  const target = press === null ? undefined : found.get(press);
  for (let i = 0; target && i < times; i += 1) {
    if (i > 0) await new Promise((done) => setTimeout(done, gap));
    target.click();
  }
  return { names: [...found.keys()], pressed: Boolean(target) };
};

/** Frames, not a clock: the page has handled the presses and sent what it sends. */
const frames = (page: Page, n: number) =>
  page.evaluate(
    (count) => new Promise<void>((done) => {
      const tick = (left: number) => (left === 0 ? done() : requestAnimationFrame(() => tick(left - 1)));
      tick(count);
    }),
    n,
  );

/** The names of the buttons on screen, once they have stopped changing. */
async function settledNames(page: Page, n: number, skip: string): Promise<string[]> {
  let last: string | null = null;
  for (;;) {
    await frames(page, n);
    const { names } = await page.evaluate(buttons, [null, 0, 0, skip, ALIKE] as const);
    if (names.join() === last) return names;
    last = names.join();
  }
}

class Presser {
  readonly report: PressReport = { pressed: [], writes: [], doubled: [], missed: [], windows: [], measured: 0, unfit: [], faults: [] };
  private readonly known = new Set<string>();
  private address = "";
  private readonly reads: () => string[];
  private asked = false;
  private kept: Record<string, string> | null = null;

  constructor(private readonly page: Page, private readonly path: string, private readonly sent: string[], private readonly skip: string) {
    this.reads = openReads(page);
    // A native confirm() covers the page, so a finger's second tap never reaches
    // the button: the first question of a press is answered «yes», a second «no».
    page.on("dialog", (d) => {
      const leaving = d.type() === "beforeunload"; // «unsaved changes», when the next button gets a fresh page
      const answer = this.asked && !leaving ? d.dismiss() : d.accept();
      this.asked ||= !leaving;
      answer.catch(() => {});
    });
  }

  /**
   * What the browser keeps, as it was on the first visit: a picked town changes
   * the button that opens the picker, and «התנתקות» forgets the token. The token
   * itself stays the newest one, since a refresh ends the one before.
   */
  async restoreStorage(): Promise<void> {
    this.kept = await this.page.evaluate((kept) => {
      const now = { ...localStorage } as Record<string, string>;
      if (!kept) return now;
      const token = now.token ?? kept.token;
      const next = token ? { ...kept, token } : kept;
      localStorage.clear();
      sessionStorage.clear();
      for (const [key, value] of Object.entries(next)) localStorage.setItem(key, value);
      return next;
    }, this.kept);
  }

  /** A fresh page with the buttons of `trail` pressed once each. */
  async open(trail: string[]): Promise<string[]> {
    // A press can still be leaving the page: then the page it went to is let in first.
    await expect(async () => {
      await this.page.waitForLoadState();
      if (this.kept) await this.restoreStorage();
      await this.page.goto(this.path);
    }).toPass({ timeout: 30_000 });
    // A page still loading stands still too: with no buttons yet, it would pass with none pressed.
    await expectLoaded(this.page, this.reads, this.path);
    let names = await settledNames(this.page, 15, this.skip);
    this.address = this.page.url();
    if (!this.path.includes("/login")) expect(this.address, "control: the page itself, not the sign-in page").not.toContain("/login");
    if (!this.kept) await this.restoreStorage();
    await this.page.evaluate(fillFields);
    // A send button may wait for its form to be filled.
    names = await settledNames(this.page, 8, this.skip);
    for (const step of trail) names = (await this.press(step, 1)) ?? names;
    return names;
  }

  /** The buttons after the press; null when it sent a write or left the page. */
  async press(name: string, times: number): Promise<string[] | null> {
    this.asked = false;
    this.sent.length = 0; // what an earlier press sent is not this one's
    try {
      const { pressed } = await this.page.evaluate(buttons, [name, times, GAP_MS, this.skip, ALIKE] as const);
      if (times > 1 && pressed) this.report.pressed.push(name);
      const names = await settledNames(this.page, 8, this.skip);
      if (this.sent.length > 0 || this.page.url() !== this.address) return null;
      const windows = await this.page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("[role=dialog], dialog[open]")]
          .filter((d) => d.checkVisibility())
          .map((d) => {
            const title = d.getAttribute("aria-labelledby") ?? "";
            const id = d.dataset.testid ?? (/^[a-z]+-[a-z-]+/.test(title) ? title : d.querySelector<HTMLElement>("[data-testid]")?.dataset.testid);
            return (id ?? "a window with no name in the code").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, "#");
          }),
      );
      for (const w of windows) if (!this.report.windows.includes(w)) this.report.windows.push(w);
      await this.page.evaluate(fillFields);
      return names;
    } catch (error) {
      if (/context was destroyed|navigation/i.test(String(error))) return null;
      throw error;
    }
  }

  /** Press `name` twice, note what left, and return the buttons on screen after it. */
  async twice(name: string, isNew: (name: string) => boolean): Promise<string[] | null> {
    const now = await this.press(name, 2);
    this.note(name);
    // Two presses close what one opens (a row, a menu): once more, to see inside.
    return now && !now.some(isNew) ? this.press(name, 1) : now;
  }

  /**
   * The screen as it stands, with 200% text (WCAG 1.4.4), then back to the
   * normal size. `opener` is null for the page as it opened: spec 94 judges
   * that one, so what does not fit there is only remembered.
   */
  async measure(opener: string | null): Promise<void> {
    if (opener !== null) await this.look(opener);
    const read = async () => {
      await scaleText(this.page, "200%");
      const r = await readTextScale(this.page);
      return [...r.offscreen, ...r.unreachable, ...r.squeezed, ...r.cut, ...r.overlapping, ...(r.overflowX > 0 ? [`${r.overflowX}px too wide: ${r.wide[0] ?? ""}`] : [])];
    };
    try {
      // A menu and an explanation read their place once, when they open. A
      // reader's text is large before the press, so they are closed, and
      // opened again in it with their button on the screen.
      const again = await this.page.evaluateHandle(() => {
        const open = [...document.querySelectorAll<HTMLElement>("[aria-expanded=true]")].filter(
          (el) => el.getAttribute("aria-haspopup") === "menu" || document.getElementById(el.getAttribute("aria-describedby") ?? "")?.getAttribute("role") === "tooltip",
        );
        for (const el of open) el.click();
        return open;
      });
      const plain = (found: string) => found.replace(/\[-?\d+, -?\d+\]|\(\d+ letters\)/g, "");
      await scaleText(this.page, "200%");
      await again.evaluate((open) => open[0]?.scrollIntoView({ block: "center" }));
      await scaleText(this.page, "200%"); // two frames: a menu closes on the scroll event
      await again.evaluate((open) => open[0]?.click());
      const fresh = (await read()).filter((found) => !this.known.has(plain(found)));
      // A window still sliding in is past the edge for a moment: only what stays counts.
      if (fresh.length > 0) await this.page.waitForFunction(() => document.getAnimations().every((a) => a.timeline !== document.timeline || a.playState !== "running" || a.effect?.getTiming().iterations === Infinity));
      const stays = fresh.length > 0 ? new Set((await read()).map(plain)) : new Set<string>();
      for (const found of fresh.filter((f) => stays.has(plain(f)))) {
        this.known.add(plain(found));
        if (opener !== null) this.report.unfit.push(`«${opener}» opened: ${found}`);
      }
      if (opener !== null) this.report.measured += 1;
      await scaleText(this.page, "");
    } catch (error) {
      if (!/context was destroyed|navigation/i.test(String(error))) throw error;
    }
  }

  /** What a press opened, at the normal text size. Read twice: a menu still moving is not judged. */
  private async look(opener: string): Promise<void> {
    const read = async () => [
      ...(await this.page.evaluate(openMenuCovered)),
      ...(await readLabels(this.page, "[role=dialog], dialog[open], [role=menu], [role=listbox]")).faults,
    ];
    try {
      const first = await read();
      if (first.length === 0) return;
      await this.page.waitForFunction(() => document.getAnimations().every((a) => a.timeline !== document.timeline || a.playState !== "running" || a.effect?.getTiming().iterations === Infinity));
      const stays = await read();
      for (const fault of first.filter((f) => stays.includes(f) && !this.known.has(f))) {
        this.known.add(fault);
        this.report.faults.push(`«${opener}» opened: ${fault}`);
      }
    } catch (error) {
      if (!/context was destroyed|navigation/i.test(String(error))) throw error;
    }
  }

  private note(name: string): void {
    for (const write of new Set(this.sent)) {
      this.report.writes.push(write);
      const times = this.sent.filter((w) => w === write).length;
      if (times > 1) this.report.doubled.push(`«${name}» sent ${times}×: ${write}`);
    }
  }
}

export async function pressEveryButtonTwice(page: Page, path: string, { chrome = false, given = {} as Record<string, string> } = {}): Promise<PressReport> {
  const sent = await holdEveryWrite(page, given);
  await page.addInitScript(() => {
    localStorage.setItem("cookieConsent", "essential");
    window.open = () => null;
  });
  const presser = new Presser(page, path, sent, chrome ? "" : `, ${CHROME}`);
  type Step = { name: string; trail: string[] };
  const seen = new Set<string>();
  const news = (names: string[] | null, trail: string[]): Step[] => {
    const fresh = (names ?? []).filter((name) => !seen.has(name));
    for (const name of fresh) seen.add(name);
    return fresh.map((name) => ({ name, trail }));
  };
  let now: string[] | null = await presser.open([]);
  await presser.measure(null);
  const todo = news(now, []);
  while (todo.length > 0) {
    const { name, trail } = todo.shift()!;
    if (!now?.includes(name)) {
      now = await presser.open(trail);
      todo.push(...news(now, trail)); // a part of the page that came after the first look
    }
    if (!now.includes(name)) {
      presser.report.missed.push([...trail, name].join(" > "));
      continue;
    }
    now = await presser.twice(name, (n) => !seen.has(n));
    if (now) await presser.measure([...trail, name].join(" > "));
    // What it opened goes first, while it is open.
    if (trail.length < DEPTH) todo.unshift(...news(now, [...trail, name]));
  }
  // The last press may still be leaving the page.
  await expect(() => presser.restoreStorage()).toPass({ timeout: 30_000 });
  return presser.report;
}
