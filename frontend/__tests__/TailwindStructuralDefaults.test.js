// MEH-3531: structural defaults in tailwind.config.js. A wrong class is made
// impossible (not generated) or right by default, so no page has to remember
// a rule and no grep has to catch it. This test compiles real class names
// through the real config and reads the CSS that comes out: behaviour, not
// source text.
//
// - MEH-4161: backdrop blur is not generated (iOS Safari drops the content of
//   a sticky/fixed element that has a backdrop-filter, WebKit bug 298709).
// - MEH-4059: h-screen / min-h-screen / max-h-screen compile to 100svh, the
//   height with Safari's toolbar shown, never to 100vh.
import { describe, it, expect } from "vitest";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import config from "../tailwind.config.js";

async function compile(classes) {
  const result = await postcss([
    tailwindcss({ ...config, content: [{ raw: `<div class="${classes}"></div>` }] }),
  ]).process("@tailwind utilities;", { from: undefined });
  return result.css;
}

describe("tailwind structural defaults (MEH-3531)", () => {
  it("control: the compiler emits CSS for an ordinary class", async () => {
    // If this is empty, every «not generated» assertion below is void.
    expect(await compile("p-4")).toContain("padding");
  });

  it.each([
    "backdrop-blur",
    "backdrop-blur-md",
    "backdrop-blur-[6px]",
    "backdrop-saturate-150",
    "backdrop-brightness-90",
  ])("%s is not generated", async (cls) => {
    expect(await compile(cls)).not.toMatch(/backdrop-filter|--tw-backdrop/);
  });

  it.each([
    ["h-screen", "height"],
    ["min-h-screen", "min-height"],
    ["max-h-screen", "max-height"],
  ])("%s compiles to 100svh", async (cls, prop) => {
    const css = await compile(cls);
    expect(css).toContain(`${prop}: 100svh`);
    // 100vh appears only inside the fallback for browsers without svh.
    const outside = css.replace(/@supports not \(min-height: 1svh\)\s*\{[\s\S]*?\}\s*\}/, "");
    expect(outside).not.toContain("100vh");
  });

  it.each([
    ["h-screen", "height"],
    ["min-h-screen", "min-height"],
    ["max-h-screen", "max-height"],
  ])("%s falls back to 100vh where svh is unsupported", async (cls, prop) => {
    const css = await compile(cls);
    const fallback = css.match(/@supports not \(min-height: 1svh\)\s*\{([\s\S]*?\})\s*\}/);
    expect(fallback?.[1]).toContain(`.${cls}`);
    expect(fallback?.[1]).toContain(`${prop}: 100vh`);
  });

  // MEH-4467: design.md 0.5.0 exports unitless line heights. From `md:` up a size
  // class with one would beat the `leading-*` that a title sets beside it.
  it.each(["text-headline-display", "text-headline-lg", "text-body-md"])("%s sets no line height", async (cls) => {
    const css = await compile(cls);
    expect(css).toContain("font-size");
    expect(css).not.toContain("line-height");
  });

  it("text-2xs keeps its line height in px", async () => {
    expect(await compile("text-2xs")).toContain("line-height: 16px");
  });
});
