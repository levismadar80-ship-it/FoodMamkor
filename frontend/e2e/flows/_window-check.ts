import fs from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { axeChecks, buttonGroupChecks, imageChecks, runLayoutChecks } from "../_screen-checks.mjs";
import { windowLook, windowPlaceChecks } from "../_window-place-check.mjs";
import type { WindowEntry } from "../window-list";
import { StepsOnPage } from "./_open-steps";
import { scaleText, textScaleReader } from "./_text-scale";

/**
 * Module:   _window-check
 * Purpose:  Open one window (a dialog, a sheet, a question) the way a person
 *           does, take its picture, measure it alone and close it again.
 * What is a fault: it did not open, or another one did; a button that is cut,
 *           covered or out of reach; sideways scroll; a small button; two
 *           buttons of one row that differ; a broken picture; an accessibility
 *           fault; a ground, corner or handle the other windows do not have; text that does not fit at 200%; the top of a window drawn by
 *           ui/WindowHead that is out of line; no way to close it; focus lost after.
 * Does NOT: press what is inside (96-every-page-press-twice does) or send a form
 *           (97-every-form does). Nothing is written: the caller holds every write.
 * Related:  ../window-list.ts · ../gallery/every-window.pictures.ts · 103-every-window.spec.ts
 * History:  MEH-4467 (creation).
 */

const WINDOWS = "[role=dialog], [role=alertdialog], dialog[open]";
/** Marks the window that is measured; the page behind it is hidden meanwhile. */
const MARK = "data-window-check";
const ALONE = `body{visibility:hidden!important} [${MARK}]{visibility:visible!important}`;
/** What the button that closes a window is called; `shut` of the list names another. */
const CLOSES = /^(סגירה|סגרו.*|ביטול|בטלו|חזרה|לא, .*|להשאיר.*|close.*|סגירת .*)$/i;

/** In the page: the controls a finger does not reach, after the window is scrolled to each one. */
function outOfReach(root: Element): string[] {
  const missed: string[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("button, a[href], input:not([type=hidden]), select, textarea, summary")) {
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || el.closest("[inert], .sr-only, .leaflet-container")) continue;
    if ((el as HTMLButtonElement).disabled || (el as HTMLInputElement).labels?.length) continue; // a label takes the press of its field
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    const name = (el.ariaLabel || el.innerText || el.id || el.tagName).replace(/\s+/g, " ").trim().slice(0, 40);
    if (r.left < -1 || r.right > document.documentElement.clientWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) {
      if (r.height < innerHeight) missed.push(`cut by the screen: "${name}"`);
      continue;
    }
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!at || !(el.contains(at) || at.contains(el))) missed.push(`covered: "${name}"`);
  }
  root.scrollTo?.(0, 0);
  return missed;
}

export class WindowOnPage extends StepsOnPage {
  private readonly top: Locator;

  constructor(page: Page, private readonly entry: WindowEntry) {
    super(page, entry.chrome === true);
    this.top = page.locator(WINDOWS).filter({ visible: true }).last();
  }

  /** Presses what opens it, and proves that this is the window the list means. */
  async open(): Promise<void> {
    for (const step of this.entry.open) await this.step(step, false);
    await expect(this.top, "a window opened").toBeVisible();
    const { is } = this.entry;
    if (is.startsWith("#")) await expect(this.page.locator(WINDOWS).filter({ visible: true }).and(this.page.getByTestId(is.slice(1))), `the window is ${is}`).toBeVisible();
    else await expect(this.top.filter({ hasText: is }).or(this.top.and(this.page.getByLabel(is))), `the window says "${is}"`).toBeVisible();
    await this.settled();
  }

  /** The window stands still: its slide is over, its pictures and its text are in. */
  private async settled(): Promise<void> {
    await expect(this.top.getByText(/^(טוען|בטעינה)/).filter({ visible: true }), "still loading").toHaveCount(0);
    await this.top.evaluate(async (el) => {
      await Promise.all(el.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {})));
      await document.fonts.ready;
    });
    await expect.poll(() => this.top.evaluate((el) => [...el.querySelectorAll("img")].every((i) => i.complete)), { message: "its pictures are in" }).toBe(true);
  }

  /** The screen as a person sees it; a window longer than the screen gets a second picture, of its end. */
  async keep(file: string): Promise<void> {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.png`, await this.page.screenshot({ animations: "disabled" }));
    const longer = await this.top.evaluate((el) => {
      const box = [el, ...el.querySelectorAll("*")].find((b) => /auto|scroll/.test(getComputedStyle(b).overflowY) && b.scrollHeight > b.clientHeight + 24 && b.clientHeight > 150);
      box?.scrollTo({ top: box.scrollHeight, behavior: "instant" });
      return box !== undefined;
    });
    if (!longer) return;
    fs.writeFileSync(`${file} · הסוף.png`, await this.page.screenshot({ animations: "disabled" }));
    await this.top.evaluate((el) => { for (const b of [el, ...el.querySelectorAll("*")]) b.scrollTop = 0; });
  }

  /** What is wrong in the window by itself, one line for each. */
  async faults(): Promise<string[]> {
    const { page } = this;
    await this.top.evaluate((el, mark) => el.setAttribute(mark, ""), MARK);
    const style = await page.addStyleTag({ content: ALONE });
    const layout = await runLayoutChecks(page, "");
    const images = await imageChecks(page);
    const axe = await axeChecks(page);
    const buttons = await buttonGroupChecks(page);
    const found = [
      ...layout.out.filter((f) => f.severity === "HIGH").map((f) => `${f.checkName}: ${f.detail}`),
      ...images.broken.map((src) => `a picture did not load: ${src}`),
      ...axe.map((v) => `axe ${v.id}: ${v.sample.join(" | ")}`),
      ...buttons.out.map((f) => `${f.checkName}: ${f.detail}`),
      ...(await this.top.evaluate(outOfReach)),
    ];
    // A window whose top is still drawn by hand is written down, not failed: each
    // moves to ui/WindowHead after Sapir sees it (HandPlacedClose.test.js holds the count).
    for (const line of await this.top.evaluate(windowLook)) found.push(`not drawn like the site's other windows: ${line}`);
    const place = await windowPlaceChecks(this.top);
    if (await this.top.locator("[data-window-head]").count()) found.push(...place);
    else for (const line of place) test.info().annotations.push({ type: "window place", description: `${this.entry.file}: ${line}` });
    for (const size of ["100%", "200%"]) {
      await scaleText(page, size);
      const read = await this.top.evaluate(textScaleReader);
      const fits = { offscreen: read.offscreen, "out of reach": read.unreachable, wide: read.wide, "a word broken": read.squeezed, "words cut": read.cut, "one over the other": read.overlapping };
      for (const [what, where] of Object.entries(fits)) if (where.length > 0) found.push(`at ${size}, ${what}: ${where.join(" | ")}`);
    }
    await scaleText(page, "");
    await style.evaluate((el) => (el as HTMLElement).remove());
    await this.top.evaluate((el, mark) => el.removeAttribute(mark), MARK);
    return found;
  }

  /** Closes it: with its button on a phone, which has no Escape key, and with Escape on a computer. */
  async close(by: "button" | "Escape"): Promise<string[]> {
    const { held, shut } = this.entry;
    const open = await this.page.locator(WINDOWS).filter({ visible: true }).count();
    if (by === "Escape") await this.page.keyboard.press("Escape");
    else {
      const named = this.top.getByRole("button", { name: shut ?? CLOSES, exact: true }).filter({ visible: true });
      if ((await named.count()) === 0) return held ? [] : ["no button closes it: a phone has no Escape key"];
      await named.first().click();
    }
    const gone = await expect(this.page.locator(WINDOWS).filter({ visible: true })).toHaveCount(open - 1, { timeout: 3000 }).then(() => true, () => false);
    if (held) return gone ? [`it closed, and the list says it does not: ${held}`] : [];
    if (!gone) return [`${by} does not close it`];
    // Where the focus went: a person with a keyboard or a screen reader goes on from there.
    const kept = await expect.poll(() => this.page.evaluate(() => document.activeElement !== null && document.activeElement !== document.body), { timeout: 2000 }).toBe(true).then(() => true, () => false);
    return kept ? [] : ["after it closed the focus is nowhere"];
  }
}
