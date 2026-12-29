/**
 * MEH-4467 (29/12/2026): a list of businesses does not load the business page's
 * code on sight. The row on /events did, 258 KB of script for every visitor.
 *  1. The link asks for the page on touch, hover or focus only, and once.
 *  2. A source scan: a link to a business page with no `prefetch` choice is
 *     BusinessLink, or its file is in NEXT_STEP with the reason.
 * Blind spot: an address held under a name the scan does not know, such as a
 * prop called `href` or a field of another object. The live page's
 * weight is measured after each deploy (scripts/checks/lighthouserc.cjs).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const prefetch = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  // The real Link's load-on-sight cannot run in jsdom: the prop it gets is what shows.
  // eslint-disable-next-line design-system/no-html-anchor -- a test double, not a control on the site
  Link: ({ children, prefetch: p, ...rest }) => <a data-prefetch={String(p)} {...rest}>{children}</a>,
  useRouter: () => ({ prefetch }),
}));

import BusinessLink from "@/components/BusinessLink";

const ROOT = path.resolve(__dirname, "..");
/** One link on its page, and the step the visitor came there to take: loading it on sight is wanted. */
const NEXT_STEP = new Set([
  "app/[locale]/about/AboutClient.jsx", // photo credits, far below the first screen
  "app/[locale]/admin/producers/AdminViewLink.jsx",
  "app/[locale]/cart/CartBusinessCard.jsx",
  "app/[locale]/order/[id]/OrderBusinessLinks.jsx",
  "app/[locale]/stories/[slug]/page.js",
  "components/RegisterNameCheck.jsx", // opens in a new tab
  "components/public/ProductSheet.jsx", // already on a business page
  "components/public/RecipeDetail.jsx",
]);

const BUSINESS_PATH = String.raw`producerPath\(|\x60/\$\{[^}]*slug\}[\x60?#]`;

/** Opening `<Link>` tags of a source text that lead to a business page and say nothing about prefetch. */
export function plainBusinessLinks(src) {
  const names = [...src.matchAll(new RegExp(String.raw`const\s+(\w+)\s*=\s*[^;\n]*(?:${BUSINESS_PATH})`, "gi"))].map((m) => m[1]);
  const found = [];
  for (const { index } of src.matchAll(/<Link\b/g)) {
    let end = index;
    for (let depth = 0; end < src.length && !(src[end] === ">" && depth === 0); end++) {
      if (src[end] === "{") depth++;
      if (src[end] === "}") depth--;
    }
    const tag = src.slice(index, end);
    const href = tag.slice(tag.indexOf("href={"));
    const leads = new RegExp(String.raw`^href=\{(?:${names.map((n) => String.raw`${n}\b|`).join("")}[^\n]*?(?:${BUSINESS_PATH}))`, "i");
    if (tag.includes("href={") && !/\sprefetch=/.test(tag) && leads.test(href)) found.push(tag);
  }
  return found;
}

const sources = ["app", "components"].flatMap((dir) =>
  readdirSync(path.join(ROOT, dir), { recursive: true })
    .map((f) => path.join(dir, String(f)).split(path.sep).join("/"))
    .filter((f) => /\.(jsx?|tsx?)$/.test(f)),
);

beforeEach(() => prefetch.mockClear());

describe("BusinessLink", () => {
  it("asks for nothing on sight", () => {
    render(<BusinessLink href="/shop" data-testid="link">shop</BusinessLink>);
    expect(screen.getByTestId("link").dataset.prefetch).toBe("false");
    expect(prefetch).not.toHaveBeenCalled();
  });

  it.each([["touch", fireEvent.touchStart], ["hover", fireEvent.pointerEnter], ["focus", fireEvent.focus]])("%s asks for the page, once", (_name, act) => {
    render(<BusinessLink href="/shop" data-testid="link">shop</BusinessLink>);
    act(screen.getByTestId("link"));
    act(screen.getByTestId("link"));
    expect(prefetch.mock.calls).toEqual([["/shop"]]);
  });
});

describe("a list links to a business page with BusinessLink", () => {
  it("self-test: the scan sees each shape, and leaves the others alone", () => {
    expect(plainBusinessLinks("<Link href={producerPath(p)}>x</Link>")).toHaveLength(1);
    expect(plainBusinessLinks("<Link href={`/${p.slug}`}>x</Link>")).toHaveLength(1);
    expect(plainBusinessLinks("const to = producerPath(p);\n<Link onClick={() => a > b} href={to}>x</Link>")).toHaveLength(1);
    expect(plainBusinessLinks("<Link prefetch={false} href={producerPath(p)}>x</Link>")).toEqual([]);
    expect(plainBusinessLinks("<BusinessLink href={producerPath(p)}>x</BusinessLink>")).toEqual([]);
    expect(plainBusinessLinks('const to = producerPath(p);\n<Link href="/map">x</Link>')).toEqual([]);
  });

  it("no plain link, and no stale row in NEXT_STEP", () => {
    const files = sources.filter((f) => plainBusinessLinks(readFileSync(path.join(ROOT, f), "utf8")).length > 0);
    expect(files.sort()).toEqual([...NEXT_STEP].sort());
  });
});
