// Breadcrumb (MEH-3080, 15/12): the trail came back from the preview branch,
// rebuilt so it does not repeat what is already on screen (Sapir 13/12: it
// repeated the header and the h1). One owner for every page type.
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => ({ aria: "נתיב ניווט", home: "בית" })[key] ?? key,
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import Breadcrumb from "@/components/Breadcrumb";

const EVENT = [{ href: "/events", label: "אירועים" }, { label: "ערב טעימות" }];
const classesOf = (el) => el.className.split(/\s+/);
const setCameFromSite = (value) => {
  // Navigation API: the first thing HistoryBackLink's read looks at.
  Object.defineProperty(window, "navigation", { value: { canGoBack: value }, configurable: true });
};
afterEach(() => {
  delete window.navigation;
});

describe("Breadcrumb — the trail", () => {
  it("«בית» leads, from the component, and links home", () => {
    render(<Breadcrumb items={EVENT} />);
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["בית", "אירועים"]);
    expect(links[0]).toHaveAttribute("href", "/");
    expect(links[1]).toHaveAttribute("href", "/events");
  });

  it("the current page is not drawn (the h1 says it) but screen readers get it", () => {
    render(<Breadcrumb items={EVENT} />);
    const current = screen.getByText("ערב טעימות");
    expect(current).toHaveAttribute("aria-current", "page");
    expect(current.closest("li")).toHaveClass("sr-only");
    expect(screen.queryByRole("link", { name: "ערב טעימות" })).toBeNull();
  });

  it("one separator between drawn crumbs, none before the hidden current page", () => {
    const { container } = render(<Breadcrumb items={EVENT} />);
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
  });

  it("the separator is a caret that points left in Hebrew and flips in English, not a «›» character", () => {
    const { container } = render(<Breadcrumb items={EVENT} />);
    const sep = screen.getByTestId("breadcrumb-separator");
    expect(sep.tagName.toLowerCase()).toBe("svg");
    expect(sep.getAttribute("class")).toContain("ltr:rotate-180");
    expect(container.querySelector("nav").textContent).not.toMatch(/[›‹]/);
  });

  it("a page right under home draws no trail («בית» alone says what the logo says)", () => {
    setCameFromSite(false);
    render(<Breadcrumb items={[{ label: "מועדפים" }]} />);
    expect(screen.queryByTestId("breadcrumb-nav")).toBeNull();
  });

  it("no items: no trail", () => {
    setCameFromSite(false);
    const { container } = render(<Breadcrumb />);
    expect(container.innerHTML).toBe("");
  });

  it("an item without href is plain text", () => {
    render(<Breadcrumb items={[{ label: "ללא קישור" }, { label: "אחרון" }]} />);
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["בית"]);
    expect(screen.getByText("ללא קישור").tagName).toBe("SPAN");
  });

  it("is a named nav landmark, desktop only whatever className the page passes", () => {
    render(<Breadcrumb items={EVENT} className="mb-4" />);
    const nav = screen.getByRole("navigation", { name: "נתיב ניווט" });
    expect(classesOf(nav)).toEqual(expect.arrayContaining(["hidden", "lg:block", "mb-4"]));
  });

  it("crumb links keep the 24px box and the 44px hit area (MEH-2400, MEH-3827)", () => {
    render(<Breadcrumb items={EVENT} />);
    for (const a of screen.getAllByRole("link")) {
      expect(classesOf(a)).toEqual(expect.arrayContaining(["tap-area", "min-h-[24px]", "min-w-[24px]"]));
    }
  });
});

// Sapir 15/12: no «→ חזרה» button on any page; the phone's own Back is the way
// back. The component must never bring one back.
describe("Breadcrumb — no back button", () => {
  it("arrival from a page of the site: still no «→ חזרה»", () => {
    setCameFromSite(true);
    const { container } = render(<Breadcrumb items={EVENT} />);
    expect(screen.queryByTestId("history-back")).toBeNull();
    expect(container.textContent).not.toContain("חזרה");
  });

  it("a page right under home renders nothing at all", () => {
    setCameFromSite(true);
    const { container } = render(<Breadcrumb items={[{ label: "מועדפים" }]} />);
    expect(container.innerHTML).toBe("");
  });

  it("phoneBack is accepted and changes nothing", () => {
    render(<Breadcrumb items={EVENT} phoneBack={false} />);
    expect(screen.getByTestId("breadcrumb-nav")).toBeInTheDocument();
  });
});
