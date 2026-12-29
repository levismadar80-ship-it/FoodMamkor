import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";

/**
 * Sapir 22/12: «אולי נחליף את התמונות לתמונות של בתי עסק» and «משהו כאן לא
 * סימטרי» on /about.
 *
 * 1. The duo shows two listed businesses' own photos (not stock), and
 *    the caption links each one to its business page.
 * 2. Both comparison column heads sit in the same 18px row box, so their
 *    names share one line.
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
// The server page's optional credit lookups are synthetic: no live requests.
const FOUND = 200;
const MISSING = 404;
const GONE = 410;
const THROTTLED = 429;
const UNAVAILABLE = 503;
let creditResponse = async (_url) => new Response("{}", { status: FOUND });
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (url) => creditResponse(url) }));
const identityTranslation = (key) => key;
vi.mock("next-intl/server", () => ({ getTranslations: async () => identityTranslation }));
vi.mock("@/components/HubFaq", () => ({ default: () => null }));
vi.mock("@/components/about/LogoStory", () => ({ default: () => null }));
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
import AboutPage from "@/app/[locale]/about/page";

const creditPaths = ["/meshek-24", "/meshek-dvir-kfar-netter"];

// Exercise the actual async server page and its client caption. Both photos
// and both credits survive a missing/unavailable listing lookup.
async function renderCreditStatuses(statuses) {
  creditResponse = async (url) => {
    const index = creditPaths.findIndex((path) => String(url).endsWith(path));
    if (index === -1) throw new Error("unexpected credit lookup");
    const status = statuses.at(index);
    if (status === "timeout") throw new Error("lookup timed out");
    return new Response("{}", { status });
  };
  render(await AboutPage({ params: Promise.resolve({ locale: "he" }) }));
  const duo = within(screen.getByTestId("about-band-duo"));
  expect(duo.getAllByRole("img")).toHaveLength(2);
  expect(duo.getByText("rear")).toBeInTheDocument();
  expect(duo.getByText("front")).toBeInTheDocument();
  return duo.queryAllByRole("link").map((anchor) => anchor.getAttribute("href"));
}

describe("/about — business photos and symmetry (22/12)", () => {
  it("the duo shows business uploads, each credited with a link to its page", () => {
    render(<AboutClient verifiedLinks={creditPaths.map((path) => path.slice(1))} />);
    const duo = screen.getByTestId("about-band-duo");
    const srcs = within(duo)
      .getAllByRole("img")
      .map((img) => img.getAttribute("src"));
    expect(srcs).toHaveLength(2);
    // Site-owned copies of the businesses' uploads, not the stock assets.
    for (const src of srcs) expect(src).toMatch(/\/about\/business-/);
    // Our R2 copies, so a view of the page spends no Cloudinary quota.
    for (const src of srcs) expect(decodeURIComponent(src ?? "")).toContain("https://img.mehamakor.co.il/o/w1200/");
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
    render(<AboutClient verifiedLinks={["meshek-dvir-kfar-netter"]} />);
    const duo = screen.getByTestId("about-band-duo");
    expect(within(duo).getByText("rear")).toBeInTheDocument();
    expect(within(duo).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/meshek-dvir-kfar-netter"]);
  });

  it("without a verified list, both names remain and neither is a link", () => {
    render(<AboutClient />);
    const duo = within(screen.getByTestId("about-band-duo"));
    expect(duo.getByText("rear")).toBeInTheDocument();
    expect(duo.getByText("front")).toBeInTheDocument();
    expect(duo.queryAllByRole("link")).toHaveLength(0);
  });

  it.each([
    [[FOUND, FOUND], creditPaths],
    [[MISSING, FOUND], [creditPaths[1]]],
    [[FOUND, GONE], [creditPaths[0]]],
    [[MISSING, GONE], []],
    [[UNAVAILABLE, FOUND], [creditPaths[1]]],
    [[FOUND, "timeout"], [creditPaths[0]]],
    [["timeout", UNAVAILABLE], []],
    [[THROTTLED, FOUND], [creditPaths[1]]],
  ])("server credit lookups %j link only confirmed listings", async (statuses, expected) => {
    expect(await renderCreditStatuses(statuses)).toEqual(expected);
  });

  it("both comparison column heads share the same top padding and row box", () => {
    render(<AboutClient />);
    const heads = within(screen.getByTestId("about-comparison")).getAllByRole(
      "columnheader",
    );
    expect(heads).toHaveLength(2);
    for (const th of heads) expect(th.className.split(/\s+/)).toContain("pt-3");
    expect(within(heads[1]).getByText(/col_super$/).className).toContain("min-h-[18px]");
  });
});
