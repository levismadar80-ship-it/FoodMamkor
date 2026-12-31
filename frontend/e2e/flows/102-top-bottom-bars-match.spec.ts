import { test, expect } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";
import { hydrated } from "./_hydrated";

/**
 * The phone's top row and its bottom bar are one family (Sapir 28/12: «אולי
 * צריך לשים גם בדיקה שהם תואמים מבחינת עוד דברים שלא חשבתי עליהם»).
 *
 * HOW. Both bars are measured on the same page and compared with each other;
 * no colour or size is written here, so a change to one bar alone fails and a
 * change to both passes. The shapes of the top row are found by what they
 * paint (a fill, a border or a shadow), not by a list, so a button added to the
 * row is checked too.
 *
 * COMPARED, light and dark: the fill, the border, the rounding, the shadow and
 * where it is drawn, blur, the colour of icons, the swell and the dimmed icon
 * under a finger, the keyboard focus ring, and no line at the row's edge.
 *
 * DIFFERENT below holds what differs on purpose. A row that stops being true
 * fails, so the table cannot go stale.
 *
 * A round button that floats alone over a list or the map is measured too, by what
 * it paints. A pill with words, and the green buttons, are not.
 *
 * NOT COVERED: how the logo and the green city look (Mehamakor's own); WebKit's drawing;
 * whether the two look well together, which a person reads in the pictures.
 */
const DIFFERENT = {
  height: "the top row holds the search and stands above the content: 44px, against 60px under the thumb",
  iconSize: "24px in a 44px row, against 26px in a 60px one",
} as const;

type Shape = { fill: string; border: string; round: boolean; ownShadow: string; shadow: string; blur: string; name: string };

/** Every painted shape inside `row`, with its look. `alone`: only the round
 * buttons and links that float by themselves over what is under them. */
const shapesIn = (page: Page, row: string, alone = false) =>
  page.locator(row).filter({ visible: true }).first().evaluate((root, alone): Shape[] => {
    const clear = (c: string) => c === "transparent" || /,\s*0\)$|\/\s*0\)$/.test(c);
    return [...root.querySelectorAll<HTMLElement>("*")].flatMap((el) => {
      const box = el.getBoundingClientRect();
      const css = getComputedStyle(el);
      // An open tab's fill and the count badge lie inside a shape. The logo is
      // the brand's own: no fill in the row.
      if (box.height < 40 || box.width < 40 || css.visibility === "hidden" || el.closest('[aria-hidden="true"]')) return [];
      if (alone && !(el.matches("button, a") && /fixed|absolute/.test(css.position) && !el.closest('[data-testid="bottom-nav"]')
        && box.width === box.height && el.checkVisibility() && box.top < innerHeight)) return [];
      // The solid band behind the row is the page's own colour, not a shape.
      if (css.backgroundColor === getComputedStyle(document.body).backgroundColor && css.boxShadow === "none") return [];
      const edge = parseFloat(css.borderTopWidth) > 0 && !clear(css.borderTopColor);
      if (clear(css.backgroundColor) && !edge && css.boxShadow === "none") return [];
      const under = [...el.children].map((c) => getComputedStyle(c)).find((c) => c.boxShadow !== "none" && Number(c.zIndex) < 0);
      return [{
        name: el.dataset.testid ?? el.getAttribute("data-mobile-discovery-cluster") ?? el.tagName,
        fill: css.backgroundColor,
        border: edge ? `${css.borderTopWidth} ${css.borderTopColor}` : "none",
        round: parseFloat(css.borderTopLeftRadius) >= box.height / 2 - 1,
        ownShadow: css.boxShadow,
        shadow: under?.boxShadow ?? "none",
        blur: css.backdropFilter || "none",
      }];
    });
  }, alone);

/** What a control does under a finger and under the keyboard. */
async function feel(page: Page, control: string, shape: string) {
  const target = page.locator(control).filter({ visible: true }).first();
  const read = () => page.locator(shape).filter({ visible: true }).first().evaluate((el) => getComputedStyle(el).transform);
  const icon = target.locator("svg").first();
  const dim = () => icon.evaluate((el) => {
    let shown = 1;
    for (let n: Element | null = el; n && n.tagName !== "BUTTON" && n.tagName !== "A"; n = n.parentElement) shown *= Number(getComputedStyle(n).opacity);
    return Math.round(shown * 100) / 100;
  });
  await target.hover();
  await page.mouse.down();
  let swell = "", dimmed = 0;
  await expect.poll(async () => {
    const [a, b] = [swell, dimmed];
    [swell, dimmed] = [await read(), await dim()];
    return a === swell && b === dimmed && swell !== "none";
  }, { message: `${control} answers a press`, timeout: 3_000 }).toBe(true);
  // Let go away from it, so nothing opens.
  await page.mouse.move(195, 420);
  await page.mouse.up();
  // A key first, then the focus: the browser then draws its keyboard look.
  await page.keyboard.press("Tab");
  await target.focus();
  // And a real Tab reaches it. Safari's own Tab passes over links, so the way
  // back to a control that stands after the logo leads elsewhere there.
  if (page.context().browser()?.browserType().name() !== "webkit") {
    await page.keyboard.press("Shift+Tab");
    await expect(target).not.toBeFocused();
    await page.keyboard.press("Tab");
    await expect(target).toBeFocused();
  }
  await expect.poll(() => target.evaluate((el) => el.matches(":focus-visible")), `${control} shows its keyboard look`).toBe(true);
  const ring = await target.evaluate((el) => {
    const css = getComputedStyle(el);
    return `${css.outlineStyle} ${css.outlineWidth} ${css.outlineColor} | ${css.boxShadow}`;
  });
  await target.evaluate((el) => (el as HTMLElement).blur());
  return { swell, dimmed, ring };
}

const iconColours = (page: Page, scope: string) =>
  page.locator(`${scope} svg`).filter({ visible: true }).evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el).color))]);

const TOP = "header [data-chrome-track]";
const BOTTOM = '[data-testid="bottom-nav"]';

// The suite asks for reduced motion; the swell under a finger is motion.
test.use({ reducedMotion: "no-preference" });

for (const theme of ["light", "dark"] as const) {
  test(`the phone's top row and bottom bar look and answer alike (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript((t) => {
      localStorage.setItem("cookieConsent", "essential");
      if (t === "dark") localStorage.setItem("theme", "dark");
    }, theme);
    await page.goto("/events");
    await hydrated(page.getByTestId("header-assistant"), "the assistant button");
    await hydrated(page.getByTestId("bottom-nav-cart"), "the bottom bar's cart");

    const look = ({ name: _name, ...rest }: Shape) => JSON.stringify(rest);
    const [top, bottom] = [await shapesIn(page, TOP), await shapesIn(page, BOTTOM)];
    expect(bottom, "the pill and the cart").toHaveLength(2);
    expect(top.length, "the search and the assistant, at least").toBeGreaterThanOrEqual(2);
    expect(bottom[0].shadow, "the bottom bar has its shadow").not.toBe("none");
    expect(new Set(bottom.map(look)).size, "the bottom bar is one look").toBe(1);
    for (const shape of top) expect({ ...shape, name: "" }, shape.name).toEqual({ ...bottom[0], name: "" });

    const line = await page.locator(TOP).first().evaluate((el) => getComputedStyle(el).borderBottomColor);
    expect(line, "no line under the row").toMatch(/^rgba\(.*, 0\)$/);

    const allowed = await iconColours(page, BOTTOM);
    const own = await iconColours(page, '[data-testid="header-discovery-location"]');
    // Icons of the row's controls; the logo's link holds none of ours.
    const used = await iconColours(page, `${TOP} :is(button, a[data-testid])`);
    expect(used.filter((c) => !allowed.includes(c) && !own.includes(c)), "an icon colour the bottom bar does not have").toEqual([]);

    const below = await feel(page, '[data-bottom-nav-pill] button', "[data-bottom-nav-pill]");
    const above = await feel(page, '[data-testid="header-assistant"]', `${TOP} [data-testid="header-assistant"]`);
    const search = await feel(page, '[data-testid="header-search-mobile"]', `${TOP} [data-mobile-discovery-cluster]`);
    expect(above, "the assistant answers as the bottom bar").toEqual(below);
    expect(search, "the search answers as the bottom bar").toEqual(below);
    // The logo has no shape of its own, so only its answer to a finger is compared.
    const logo = await feel(page, "header a.logo-glow", "header a.logo-glow");
    expect([logo.swell, logo.dimmed], "the logo answers as the bottom bar").toEqual([below.swell, below.dimmed]);
  });
}

for (const [path, buttons] of [["/producers", ["back-to-top"]], ["/map", ["map-key-toggle-mobile", "map-near-me-pill"]]] as const) {
  test(`a round button that floats over ${path} is the same shape`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
    await page.goto(path);
    await hydrated(page.getByTestId("bottom-nav-cart"), "the bottom bar's cart");
    if (path === "/producers") {
      // It appears on the way up. The page reads where it stands once a frame,
      // so each move gets a frame of its own: Safari took both in one, which is
      // a move down (nightly run 52655393831).
      const move = (by: number) => page.evaluate((y) => new Promise<void>((done) => {
        window.scrollBy(0, y);
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }), by);
      await expect.poll(async () => {
        await move(900);
        await move(-300);
        return page.getByTestId("back-to-top").isVisible();
      }).toBe(true);
    }
    const [bar] = await shapesIn(page, BOTTOM);
    const floating = await shapesIn(page, "body", true);
    expect(floating.map((s) => s.name), "found on the page, not from a list").toEqual(expect.arrayContaining([...buttons]));
    for (const shape of floating) expect({ ...shape, name: "" }, shape.name).toEqual({ ...bar, name: "" });
  });
}

test("what differs between the two bars is only what is written down", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/events");
  await hydrated(page.getByTestId("header-assistant"), "the assistant button");
  const measure = (shapes: string[], icon: string) => page.evaluate(([list, svg]) => {
    const boxes = (list as string[]).map((s) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).find((b) => b.width)!);
    // Between the two, whichever stands first (Hebrew and English mirror each other).
    const gap = Math.max(boxes[0].left, boxes[1].left) - Math.min(boxes[0].right, boxes[1].right);
    const edge = [...document.querySelectorAll(svg as string)].map((e) => e.getBoundingClientRect()).find((b) => b.width)!;
    return { height: Math.round(boxes[0].height), gap: Math.round(gap), iconSize: Math.round(edge.width) };
  }, [shapes, icon] as const);
  const top = await measure([`${TOP} [data-mobile-discovery-cluster]`, `${TOP} [data-testid="header-assistant"]`], '[data-testid="header-assistant"] svg');
  const bottom = await measure(["[data-bottom-nav-pill]", '[data-testid="bottom-nav-cart"]'], '[data-testid="bottom-nav-cart"] svg');
  const differs = (Object.keys(top) as (keyof typeof top)[]).filter((k) => top[k] !== bottom[k]);
  expect(new Set<string>(differs)).toEqual(new Set(Object.keys(DIFFERENT)));
});
