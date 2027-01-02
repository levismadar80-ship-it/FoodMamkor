import { expect, type Locator, type Page } from "@playwright/test";

/**
 * Module:   _open-steps
 * Purpose:  Press, type and pick by the short steps that ../form-list.ts and
 *           ../window-list.ts are written in: a button's name, `#its-test-id`,
 *           `field=words`, `file=a picture`, `/another-page`, `its-test-id:value`, `:last` after a
 *           button that a page has many of, ` last` for the last choice inside a part, and `?` before a step that is skipped
 *           when its button is not there.
 * Does NOT: open the page, or say what is right about what a step opened.
 * Related:  _form-check.ts (forms) · _window-check.ts (windows)
 * History:  MEH-4467 (moved out of _form-check.ts when the windows needed it).
 */

const SCROLLED_MS = 6000;

export class StepsOnPage {
  /** The menu the last step opened. */
  private menu: Locator | null = null;

  /** `chrome`: the button is in a part every page shares (the header, the footer), outside `main`. */
  constructor(protected readonly page: Page, private readonly chrome: boolean) {}

  /** The part of the page in front: the top dialog, else the page. */
  protected async front(): Promise<Locator> {
    const dialogs = this.page.locator("[role=dialog]:visible, [role=alertdialog]:visible, dialog[open]:visible, [role=menu]:visible");
    if ((await dialogs.count()) > 0) return dialogs.last();
    return this.chrome ? this.page.locator("body") : this.page.locator("main:visible").last();
  }

  /** A button by its test id, or by its name (the whole name first). */
  protected async button(written: string): Promise<Locator> {
    const front = await this.front();
    const name = written.replace(/:last$/, "");
    if (name.endsWith(" last")) return front.getByTestId(name.slice(1, -5)).getByRole("radio").filter({ visible: true }).last();
    if (name.startsWith("#")) {
      const all = front.getByTestId(name.slice(1)).filter({ visible: true });
      return name === written ? all.first() : all.last();
    }
    const kinds = front.locator("button, [role=button], [role=tab], [role=radio], [role=switch], summary, a, label").filter({ visible: true });
    const whole = kinds.and(this.page.getByText(name, { exact: true }).or(this.page.getByLabel(name, { exact: true })));
    return (await whole.count()) > 0 ? whole.first() : kinds.filter({ hasText: name }).or(kinds.and(this.page.getByLabel(name))).first();
  }

  /** One step: a press on a button, or «field=words» typed into the field whose id, test id or label holds the name («⏎» at its end presses Enter). */
  async step(written: string, enter = true): Promise<void> {
    if (written.startsWith("/")) {
      await this.page.goto(written);
      return;
    }
    const maybe = written.startsWith("?");
    const [name, words] = written.slice(maybe ? 1 : 0).split("=");
    if (words !== undefined) {
      const front = await this.front();
      if (name === "file") {
        const [one, many] = ["", "[multiple]"].map((kind) => front.locator(`input[type=file]${kind}`));
        return ((await many.count()) > 0 ? many : one).first().setInputFiles(words);
      }
      const field = front.locator(`[id*="${name}"], [data-testid*="${name}"], [aria-label*="${name}"]`).and(front.locator("input, textarea")).or(front.getByLabel(name)).filter({ visible: true }).first();
      await field.fill(words.replace(/⏎$/, ""));
      if (enter || words.endsWith("⏎")) await field.press("Enter"); // inside the form, Enter would send it
      return;
    }
    const [list, option] = name.split(":"); // «its-test-id:value» picks from a list
    if (option !== "last" && /^[a-z-]+$/.test(option ?? "")) {
      const question = (await this.front()).getByTestId(list);
      const tile = question.locator(`[role=radio][data-value="${option}"]`); // tiles (ui/PillChoice), else a dropdown
      await question.waitFor();
      await ((await tile.count()) > 0 ? tile.click() : question.selectOption(option));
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
    const openAgain = async () => {
      if (!menu || (await button.isVisible())) return;
      if ((await menu.getAttribute("aria-expanded").catch(() => null)) !== "true") await menu.click();
      await appears(1000);
    };
    for (let again = 0; menu && again < 4 && !(await button.isVisible()); again += 1) await openAgain();
    // Parts far down a page are drawn when they come near the screen.
    for (let screens = 0; screens < 12 && !(await button.isVisible()); screens += 1) {
      // eslint-disable-next-line e2e-sticky/no-bare-wheel -- the spec runs in the mobile Chromium project only, and the end of the page is a fine place to stop
      await this.page.mouse.wheel(0, 800);
      await appears(400);
    }
    await expect(button, `«${name}» is on the page`).toBeVisible();
    // A list that is read again draws its rows anew, and the button with them.
    // A menu can close here too, after its button was seen.
    await expect(async () => {
      await openAgain();
      await button.scrollIntoViewIfNeeded({ timeout: 2000 });
    }).toPass({ timeout: SCROLLED_MS });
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
}
