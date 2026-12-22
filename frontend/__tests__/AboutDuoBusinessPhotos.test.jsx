import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";

/**
 * Sapir 22/12: «אולי נחליף את התמונות לתמונות של בתי עסק» and «משהו כאן לא
 * סימטרי» on /about.
 *
 * 1. The offset duo shows two listed businesses' own photos (not stock), and
 *    the caption links each one to its business page.
 * 2. Both comparison column heads sit in the same 18px row box, so their
 *    names share one line.
 * 3. The «למה מהמקור» cards are start-aligned on the phone, like the chapter
 *    label above them; centred only from md, where they are three columns.
 *
 * Mocks mirror AboutCalmPass.test.jsx, except t.rich, which calls the tag
 * renderers so the credit links render.
 */
vi.mock("next-intl", () => ({
  useTranslations: (ns) => {
    const t = (k) => (ns ? `${ns}.${k}` : k);
    t.rich = (k, tags = {}) => [
      ns ? `${ns}.${k}` : k,
      ...Object.entries(tags).map(([name, fn]) => (
        <span key={name}>{fn(name)}</span>
      )),
    ];
    return t;
  },
}));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/about",
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    // eslint-disable-next-line design-system/no-html-anchor -- test mock of Link
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: {} })),
    post: vi.fn(() => Promise.resolve({ data: {} })),
    put: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));
vi.mock("next/image", () => ({
  default: ({ alt, src }) => (
    // eslint-disable-next-line @next/next/no-img-element -- test mock of next/image
    <img alt={alt} src={typeof src === "string" ? src : ""} />
  ),
}));
vi.mock("@/components/BusinessCtaLink", () => ({
  default: ({ children, href, className }) => (
    // eslint-disable-next-line design-system/no-html-anchor -- test mock of Link
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

beforeAll(() => {
  global.IntersectionObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  };
});

import AboutClient from "@/app/[locale]/about/AboutClient";

describe("/about — business photos and symmetry (22/12)", () => {
  it("the duo shows business uploads, each credited with a link to its page", () => {
    render(<AboutClient />);
    const duo = screen.getByTestId("about-band-duo");
    const srcs = within(duo)
      .getAllByRole("img")
      .map((img) => img.getAttribute("src"));
    expect(srcs).toHaveLength(2);
    // Site-owned copies of the businesses' uploads, not the stock assets.
    for (const src of srcs) expect(src).toMatch(/\/about\/business-/);
    const hrefs = within(duo)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/meshek-24", "/meshek-dvir-kfar-netter"]);
    // Neither photo is decorative any more: both carry a stored alt key.
    expect(
      within(duo)
        .getAllByRole("img")
        .map((i) => i.getAttribute("alt")),
    ).toEqual(["about.img.duo_rear_alt", "about.img.duo_front_alt"]);
  });

  it("a business with no page now is named without a link", () => {
    render(<AboutClient unlisted={["meshek-24"]} />);
    const duo = screen.getByTestId("about-band-duo");
    expect(within(duo).getByText("rear")).toBeInTheDocument();
    expect(within(duo).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/meshek-dvir-kfar-netter"]);
  });

  it("both comparison column heads share the same top padding and row box", () => {
    render(<AboutClient />);
    const heads = within(screen.getByTestId("about-comparison")).getAllByRole(
      "columnheader",
    );
    expect(heads).toHaveLength(2);
    for (const th of heads) expect(th.className.split(/\s+/)).toContain("pt-3");
    expect(heads[1].querySelector("span").className).toContain("min-h-[18px]");
  });

  it("the benefit cards are start-aligned on the phone, centred from md", () => {
    render(<AboutClient />);
    const title = screen.getByText(/benefits\.local\.title$/);
    const card = title.closest("div");
    const cls = card.className.split(/\s+/);
    expect(cls).toContain("text-start");
    expect(cls).toContain("md:text-center");
    expect(cls).not.toContain("text-center");
  });
});
