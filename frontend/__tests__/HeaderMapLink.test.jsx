import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const pathnameRef = { current: "/" };
const toolbarRef = { current: null };

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch: _prefetch, ...rest }) => <a href={href} {...rest}>{children}</a>,
  usePathname: () => pathnameRef.current,
  useRouter: () => ({ prefetch: vi.fn() }),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => (key === "nav.map" ? "מפה" : key) }));
vi.mock("@/lib/mobile-discovery-toolbar", () => ({ useDiscoveryToolbarState: () => toolbarRef.current }));

import HeaderMapLink from "@/components/HeaderMapLink";

describe("HeaderMapLink: the phone's way to the map (MEH-4467)", () => {
  beforeEach(() => {
    pathnameRef.current = "/";
    toolbarRef.current = null;
  });

  it("is a named link to the map, on a phone only", () => {
    render(<HeaderMapLink />);
    const link = screen.getByRole("link", { name: "מפה" });
    expect(link).toHaveAttribute("href", "/map");
    expect(link).toHaveClass("md:hidden", "size-touch");
  });

  it("opens the map on the places the page is narrowed to", () => {
    toolbarRef.current = { mapHref: "/map?city=חיפה&category=bread" };
    render(<HeaderMapLink />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/map?city=חיפה&category=bread");
  });

  it("falls back to the whole map while the page has not handed one over", () => {
    toolbarRef.current = { mapHref: undefined };
    render(<HeaderMapLink />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/map");
  });

  it.each(["/", "/producers", "/about", "/events", "/rescue"])("is drawn on %s", (path) => {
    pathnameRef.current = path;
    render(<HeaderMapLink />);
    expect(screen.getByTestId("header-map")).toBeInTheDocument();
  });

  it("is the current page on the map, so the search beside it keeps its width", () => {
    pathnameRef.current = "/map";
    render(<HeaderMapLink />);
    expect(screen.getByRole("link", { name: "מפה" })).toHaveAttribute("aria-current", "page");
  });

  it("is not the current page anywhere else", () => {
    pathnameRef.current = "/producers";
    render(<HeaderMapLink />);
    expect(screen.getByRole("link", { name: "מפה" })).not.toHaveAttribute("aria-current");
  });

  // The pages that have no bottom bar.
  it.each(["/register/producer", "/admin"])("is not drawn on %s", (path) => {
    pathnameRef.current = path;
    const { container } = render(<HeaderMapLink />);
    expect(container).toBeEmptyDOMElement();
  });
});
