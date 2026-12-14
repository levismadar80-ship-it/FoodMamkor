/**
 * MEH-3069 — a person's initial comes from avatarInitial() in
 * components/ui/Avatar.jsx, and the signed-in person's circle is <Avatar>.
 * Before 13/11 `name.trim().charAt(0).toUpperCase()` was copied into four
 * files (Header, AccountSheet, BottomNav, settings) in four circle styles;
 * charAt(0) also splits a name that opens with an emoji.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { render } from "@testing-library/react";
import Avatar, { avatarInitial } from "@/components/ui/Avatar";

const ROOT = path.resolve(__dirname, "..");
const OWNER = "components/ui/Avatar.jsx";

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "__tests__") continue;
      walk(p, out);
    } else if (/\.(jsx?|tsx?)$/.test(e.name) && !/\.(test|spec)\./.test(e.name)) {
      out.push(p);
    }
  }
  return out;
}
const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d))).map((p) => ({
  rel: path.relative(ROOT, p).split(path.sep).join("/"),
  src: fs.readFileSync(p, "utf8"),
}));

// a first letter taken by hand: .charAt(0), Array.from(x)[0] (one level of
// nested parens, e.g. Array.from(name.trim())[0]) or [...x][0]
const HAND_INITIAL = /\.charAt\(0\)|Array\.from\((?:[^()]|\([^()]*\))*\)\[0\]|\[\.\.\.[\w.?]+\]\[0\]/;

describe("AvatarGuard (MEH-3069)", () => {
  it("control: corpus is real and the owner holds the pattern", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(HAND_INITIAL.test(files.find((f) => f.rel === OWNER).src)).toBe(true);
  });

  it("the pattern catches the hand-written shapes (self-test)", () => {
    for (const src of [
      '(user.name || "?").trim().charAt(0).toUpperCase()', // the old Header line
      "Array.from(name)[0]", // the old OwnerCard line
      "Array.from(name.trim())[0]",
      "[...name][0]",
    ]) expect(HAND_INITIAL.test(src)).toBe(true);
    expect(HAND_INITIAL.test("avatarInitial(name)")).toBe(false);
  });

  it("no hand-taken first letter outside ui/Avatar.jsx", () => {
    const offenders = files.filter((f) => f.rel !== OWNER && HAND_INITIAL.test(f.src)).map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  it("every file that renders user.avatar_url uses <Avatar>", () => {
    const offenders = files
      .filter((f) => f.rel !== OWNER && /\.avatar_url\b/.test(f.src))
      .filter((f) => !/<Avatar\b/.test(f.src))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });

  // MEH-3461: the owner's / host's circle on public pages was still drawn by
  // hand in six files, each its own size and colours. A file that takes an
  // initial now renders it through <Avatar>, unless it is listed here.
  const DRAWS_OWN_CIRCLE_OK = {
    // fills a 40px photo slot in the search suggestion row; no circle of its own
    "components/HeroSearch.jsx": "fills the suggestion thumb",
    // seeded per-review colours (ReviewInitial), a separate design
    "components/ReviewsSection.jsx": "ReviewInitial, seeded colours",
    "app/[locale]/producer/dashboard/reviews/page.js": "ReviewInitial, seeded colours",
  };
  it("MEH-3461: a file that takes an initial renders it with <Avatar>", () => {
    const offenders = files
      .filter((f) => f.rel !== OWNER && /\bavatarInitial\(/.test(f.src) && !/<Avatar\b/.test(f.src))
      .filter((f) => !(f.rel in DRAWS_OWN_CIRCLE_OK))
      .map((f) => f.rel);
    expect(offenders, "render <Avatar name=…> instead of a hand-drawn circle").toEqual([]);
  });
  it("MEH-3461: the allow-list still names real files that take an initial", () => {
    for (const rel of Object.keys(DRAWS_OWN_CIRCLE_OK)) {
      const f = files.find((x) => x.rel === rel);
      expect(f, rel).toBeTruthy();
      expect(/\bavatarInitial\(/.test(f.src), rel).toBe(true);
    }
  });

  it("avatarInitial: one code point, upper-cased, fallback when empty", () => {
    expect(avatarInitial("שירה כהן")).toBe("ש");
    expect(avatarInitial("  dana ")).toBe("D");
    expect(avatarInitial("😀 Tal")).toBe("😀");
    expect(avatarInitial("")).toBe("?");
    expect(avatarInitial(null, "")).toBe("");
  });

  // MEH-3539: inside a control whose aria-label already names the person, the
  // letter must not be a text node (axe label-content-name-mismatch counts
  // aria-hidden text too), so `decorative` draws it from data-initial by CSS.
  it("decorative: aria-hidden circle, no text node, letter in data-initial", () => {
    const { container } = render(createElement(Avatar, { name: "נועה", decorative: true }));
    const circle = container.querySelector("[data-avatar]");
    expect(circle.getAttribute("aria-hidden")).toBe("true");
    expect(circle.textContent).toBe("");
    expect(circle.querySelector("[data-initial]").getAttribute("data-initial")).toBe("נ");
  });

  it("not decorative: the letter is text and the circle is not hidden", () => {
    const { container } = render(createElement(Avatar, { name: "נועה" }));
    const circle = container.querySelector("[data-avatar]");
    expect(circle.hasAttribute("aria-hidden")).toBe(false);
    expect(circle.textContent).toBe("נ");
  });

  // MEH-4605 (finding 9, «תמונה בלי מידות»): the photo carries the circle's
  // size as attributes, like every other <img> on a public page.
  it("a photo: the <img> carries width and height = size", () => {
    const { container } = render(createElement(Avatar, { src: "https://example.test/a.jpg", size: 48 }));
    const img = container.querySelector("img");
    expect(img.getAttribute("width")).toBe("48");
    expect(img.getAttribute("height")).toBe("48");
  });
});
