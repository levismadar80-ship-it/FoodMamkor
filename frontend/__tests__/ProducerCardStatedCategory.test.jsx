import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import ProducerCard from "@/components/ProducerCard";

vi.mock("@/lib/use-badge-copy", async () => (await import("./helpers/he-badge-copy")).badgeCopyMock);
vi.mock("next-intl", () => ({
  useTranslations: () => Object.assign((key) => key, { has: () => false, rich: (key) => key }),
  useLocale: () => "he",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, prefetch: _prefetch, ...rest }) => <a {...rest}>{children}</a>,
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@/components/CardHeart", () => ({ default: () => null }));

const CATEGORY = "חלב וגבינות";
const producer = { id: 1, slug: "x", name: "חוות השקמה", city: "רחובות", short_description: "גבינות עזים בעבודת יד", images: [], categories: [{ id: 7, name: CATEGORY }] };

// Sapir 29/12: under «לחמים ואפייה מבתי עסק מקומיים» every card said it again.
describe("ProducerCard statedCategory: the list's title names the category", () => {
  it.each([7, "7"])("a card of that category leaves it out (id %j), and keeps the town", (id) => {
    const { container } = render(<ProducerCard producer={producer} statedCategory={id} />);
    expect(container).not.toHaveTextContent(CATEGORY);
    expect(screen.getByTestId("card-place")).toHaveTextContent(producer.city);
    expect(screen.getByTestId("card-description")).toHaveAttribute("data-gives-way");
  });

  it("also when there is no description to show instead", () => {
    const { container } = render(<ProducerCard producer={{ ...producer, short_description: null }} statedCategory={7} />);
    expect(container).not.toHaveTextContent(CATEGORY);
  });

  it.each([8, undefined])("a card of another category, or with no title to repeat (%j), says its own", (id) => {
    render(<ProducerCard producer={producer} statedCategory={id} />);
    expect(screen.getByTestId("location-line")).toHaveTextContent(CATEGORY);
  });
});
