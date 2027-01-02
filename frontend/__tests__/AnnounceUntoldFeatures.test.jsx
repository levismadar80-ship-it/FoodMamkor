/**
 * MEH-4506 — what the site already does, said where users look.
 *
 *   - The draft preview (/v/) says what the page costs, in the words of the
 *     billing phase: the launch sentence while nothing is billed, the
 *     threshold sentence after. The phase is the server's, not typed here.
 *   - /about «מה אפשר לעשות כאן» lists every customer line, at the anchor the
 *     footer links to.
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import DraftPreviewClient from "@/app/[locale]/draft-preview/[token]/DraftPreviewClient";
import WhatYouCanDo, { WHAT_YOU_CAN_DO_ID, WHAT_YOU_CAN_DO_ITEMS } from "@/components/about/WhatYouCanDo";
import { shown } from "./helpers/shown-text";

let phase = "launch";
vi.mock("@/lib/pricing", async (importActual) => {
  const actual = await importActual();
  return { ...actual, currentPriceList: () => ({ ...actual.currentPriceList(), phase }) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/about" }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/app/[locale]/producer/[id]/ProducerDetail", () => ({
  default: () => <div data-testid="producer-detail" />,
}));

// jsdom has no IntersectionObserver; FadeInSection needs one (same stub as
// AboutPortraitAriaRole.test.jsx).
beforeAll(() => {
  global.IntersectionObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  };
});

function wrap(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  phase = "launch";
  api.get.mockResolvedValue({ data: { id: "p-1", name: "משק הדוגמה" } });
});

describe("draft preview price line", () => {
  it("in the launch phase gives the facts-sheet price answer, and links the price list", async () => {
    wrap(<DraftPreviewClient token="aaa.bbb.ccc" />);
    const line = await screen.findByTestId("draft-preview-price");
    expect(line).toHaveTextContent(he.pricing.preview.launch.split("{")[0]);
    expect(line.textContent).not.toContain("{noticeDays}");
    expect(line.textContent).toMatch(/נודיע \d+ יום מראש/);
    expect(within(line).getByRole("link", { name: he.pricing.link_full })).toHaveAttribute(
      "href",
      expect.stringContaining("/join/pricing"),
    );
  });

  it("once billing starts, the launch sentence is gone and the threshold is filled in", async () => {
    phase = "billing";
    wrap(<DraftPreviewClient token="aaa.bbb.ccc" />);
    const line = await screen.findByTestId("draft-preview-price");
    expect(line).not.toHaveTextContent(he.pricing.preview.launch.split("{")[0]);
    expect(line.textContent).not.toContain("{threshold}");
    expect(line.textContent).toMatch(/\d\u00A0₪/);
  });
});

describe("/about «מה אפשר לעשות כאן»", () => {
  it("renders the heading and every customer line, at the footer's anchor", () => {
    const { container } = wrap(<WhatYouCanDo />);
    const section = screen.getByTestId("about-what-you-can-do");
    expect(section.id).toBe(WHAT_YOU_CAN_DO_ID);
    expect(section).toHaveTextContent(he.about.consumer.can_do.heading);
    const items = within(section).getAllByRole("listitem");
    expect(items).toHaveLength(Object.keys(he.about.consumer.can_do.items).length);
    WHAT_YOU_CAN_DO_ITEMS.forEach((key, i) => {
      expect(items[i]).toHaveTextContent(shown(he.about.consumer.can_do.items[key]));
    });
    expect(container.textContent).not.toMatch(/about\.consumer/);
  });
});
