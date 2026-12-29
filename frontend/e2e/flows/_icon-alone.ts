/**
 * Module:   _icon-alone
 * Purpose:  An icon stands beside its sentence, not on a line of its own.
 *           In a row that may wrap, a sentence longer than the screen drops
 *           under the icon and leaves it alone above (MEH-4467: the assistant's
 *           line on the dashboard of a draft business, at 375).
 * How:      iconAlone runs inside the page: page.evaluate(iconAlone).
 * Does NOT: judge a picture larger than a letter, or a column layout.
 * Related:  _page-looks.ts (measures it on every page)
 */
export function iconAlone(): { measured: number; alone: string[] } {
  const icons = Array.from(document.querySelectorAll<SVGElement>("svg")).filter((icon) => {
    const { width, height } = icon.getBoundingClientRect();
    const row = icon.parentElement && getComputedStyle(icon.parentElement);
    return width > 0 && width <= 24 && height <= 24 && /flex/.test(row?.display ?? "") && row?.flexDirection === "row" && row.flexWrap === "wrap" && icon.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  });
  const alone = icons.filter((icon) => {
    const { top, bottom } = icon.getBoundingClientRect();
    const others = Array.from(icon.parentElement!.children).filter((el) => el !== icon && el.getBoundingClientRect().width > 0);
    return others.length > 0 && others.every((el) => el.getBoundingClientRect().top >= bottom || el.getBoundingClientRect().bottom <= top);
  });
  return { measured: icons.length, alone: alone.map((icon) => `the icon above «${(icon.parentElement!.textContent ?? "").trim().slice(0, 50)}»`) };
}
