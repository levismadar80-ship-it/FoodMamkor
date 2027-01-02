// What must hold on every page of the site, whatever was pressed before it
// (MEH-4821 trial). Bombadil wanders on its own and checks these after each step.
import { always, eventually, now } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";
export * from "@antithesishq/bombadil/browser/defaults";

const text = extract((state) => (state.document.body as HTMLElement | null)?.innerText ?? "");

/** A value that is missing, or a text key, must never reach a reader. */
const broken = extract((state) => {
  const shown = (state.document.body as HTMLElement | null)?.innerText ?? "";
  const bad = shown.match(/.{0,40}(\bundefined\b|\bNaN\b|Invalid Date|\[object Object\]|\bnull\b|MISSING_MESSAGE).{0,40}/);
  return bad ? bad[0] : "";
});
export const nothing_broken_is_shown = always(() => broken.current === "");

/** A time range that ends before it starts; past midnight is allowed to 06:00. */
const backwards = extract((state) => {
  const shown = (state.document.body as HTMLElement | null)?.innerText ?? "";
  for (const m of shown.matchAll(/(\d\d):(\d\d)\s?[–-]\s?(\d\d):(\d\d)/g)) {
    const from = Number(m[1]) * 60 + Number(m[2]);
    const to = Number(m[3]) * 60 + Number(m[4]);
    if (to <= from && to > 360) return m[0];
  }
  return "";
});
export const hours_run_forward = always(() => backwards.current === "");

const wide = extract((state) => state.document.documentElement.scrollWidth - state.window.innerWidth);
export const nothing_is_wider_than_the_screen = always(
  now(() => wide.current > 1).implies(eventually(() => wide.current <= 1).within(3, "seconds")),
);

const nameless = extract((state) =>
  [...state.document.querySelectorAll('[role="dialog"]')].filter(
    (d) => d.getBoundingClientRect().height > 0 && !d.getAttribute("aria-label") && !d.getAttribute("aria-labelledby"),
  ).length,
);
export const every_window_has_a_name = always(() => nameless.current === 0);

export const a_page_is_never_left_empty = always(
  now(() => text.current.trim() === "").implies(eventually(() => text.current.trim() !== "").within(10, "seconds")),
);
