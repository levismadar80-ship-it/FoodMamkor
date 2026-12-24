/**
 * MEH-4088 — a breadcrumb crumb does not prefetch on sight; it prefetches on
 * intent, like the rest of the site chrome (MEH-2850 / MEH-3628).
 *
 * Measured 02/12 on production: the «בית» crumb on /producers prefetched the
 * home page's RSC and its JS chunks (~137 KB) into every load, which is most
 * of why /producers was over the Lighthouse byte budget.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, screen } from "@testing-library/react";

const prefetch = vi.fn();

vi.mock("@/i18n/navigation", () => ({
  // The real Link's viewport prefetch cannot run in jsdom, so the prop it
  // receives is the observable: rendered as data-prefetch.
  Link: ({ children, href, prefetch: p, ...props }) => (
    // eslint-disable-next-line design-system/no-html-anchor -- a test double, not a control on the site
    <a href={href} data-prefetch={String(p)} {...props}>{children}</a>
  ),
  useRouter: () => ({ prefetch, push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

import Breadcrumb from "@/components/Breadcrumb";

// «בית» is the component's own first crumb (MEH-3080).
const ITEMS = [
  { href: "/events", label: "אירועים" },
  { label: "כאן" },
];

beforeEach(() => prefetch.mockClear());

describe("Breadcrumb — prefetch on intent, not on sight (MEH-4088)", () => {
  it("every linked crumb turns viewport prefetch off", () => {
    render(<Breadcrumb items={ITEMS} />);
    const links = screen.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/", "/events"]);
    for (const a of links) expect(a.getAttribute("data-prefetch")).toBe("false");
  });

  it("rendering prefetches nothing; a touch prefetches that crumb's page", () => {
    render(<Breadcrumb items={ITEMS} />);
    expect(prefetch).not.toHaveBeenCalled();
    fireEvent.touchStart(screen.getByRole("link", { name: "אירועים" }));
    expect(prefetch.mock.calls).toEqual([["/events"]]);
  });
});
