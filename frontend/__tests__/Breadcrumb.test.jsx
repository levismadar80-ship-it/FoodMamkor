import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => (key === "aria" ? "פירורי לחם" : key),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import Breadcrumb from "@/components/Breadcrumb";

const ITEMS = [
  { href: "/", label: "בית" },
  { href: "/events", label: "אירועים" },
  { label: "ערב טעימות" }, // current page — no href
];

describe("Breadcrumb", () => {
  it("renders nothing when items is empty", () => {
    const { container } = render(<Breadcrumb items={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("renders nothing when items is omitted", () => {
    const { container } = render(<Breadcrumb />);
    expect(container.innerHTML).toBe("");
  });

  it("exposes a localized nav landmark", () => {
    render(<Breadcrumb items={ITEMS} />);
    expect(screen.getByRole("navigation", { name: "פירורי לחם" })).toBeInTheDocument();
  });

  it("renders non-last items with an href as links", () => {
    render(<Breadcrumb items={ITEMS} />);
    expect(screen.getByRole("link", { name: "בית" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "אירועים" })).toHaveAttribute(
      "href",
      "/events",
    );
  });

  it("renders the last item as plain text with aria-current=page (no link)", () => {
    render(<Breadcrumb items={ITEMS} />);
    expect(screen.queryByRole("link", { name: "ערב טעימות" })).not.toBeInTheDocument();
    const current = screen.getByText("ערב טעימות");
    expect(current).toHaveAttribute("aria-current", "page");
  });

  it("renders a separator between items but not after the last", () => {
    const { container } = render(<Breadcrumb items={ITEMS} />);
    const separators = container.querySelectorAll('[aria-hidden="true"]');
    expect(separators).toHaveLength(ITEMS.length - 1);
  });

  it("renders a non-last item without href as plain text", () => {
    render(
      <Breadcrumb
        items={[{ label: "ללא קישור" }, { label: "אחרון" }]}
      />,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("ללא קישור")).toBeInTheDocument();
  });
});

// Sapir 11/12: /producers still showed «בית › כל בתי העסק» on a phone, because
// the MEH-2989 / MEH-3019 phone rule had been written into each page's
// className and eight pages never got it. The rule is now the component's own,
// so a page cannot forget it.
describe("Breadcrumb — the phone rule lives in the component", () => {
  const classesOf = (el) => el.className.split(/\s+/);
  const setCameFromSite = (value) => {
    // Navigation API: the first thing HistoryBackLink's read looks at.
    Object.defineProperty(window, "navigation", { value: { canGoBack: value }, configurable: true });
  };
  afterEach(() => {
    delete window.navigation;
  });

  it("the trail is desktop only whatever className the page passes", () => {
    setCameFromSite(false);
    render(<Breadcrumb items={ITEMS} className="mb-4" />);
    const nav = screen.getByTestId("breadcrumb-nav");
    expect(classesOf(nav)).toEqual(expect.arrayContaining(["hidden", "lg:block", "mb-4"]));
  });

  it("arrival from a page of the site: one «→ חזרה», phone only", () => {
    setCameFromSite(true);
    render(<Breadcrumb items={ITEMS} />);
    const backs = screen.getAllByTestId("history-back");
    expect(backs).toHaveLength(1);
    expect(classesOf(backs[0])).toContain("lg:hidden");
  });

  it("direct arrival (WhatsApp, Google): no «→ חזרה» at all", () => {
    setCameFromSite(false);
    render(<Breadcrumb items={ITEMS} />);
    expect(screen.queryByTestId("history-back")).toBeNull();
  });

  it("phoneBack={false}: a page with its own back control gets none from here", () => {
    setCameFromSite(true);
    render(<Breadcrumb items={ITEMS} phoneBack={false} />);
    expect(screen.queryByTestId("history-back")).toBeNull();
    expect(classesOf(screen.getByTestId("breadcrumb-nav"))).toEqual(expect.arrayContaining(["hidden", "lg:block"]));
  });
});
