/**
 * MEH-4467 (27/12) — where the business card stands on the page: on
 * a phone over the photo for a visitor, under the owner's photo pencil, below the
 * masthead when there is no photo; one logo and one h1; and «להזמנה» on
 * screen from the start when the business takes orders on the site.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

const state = vi.hoisted(() => ({ producer: null, user: null, bar: null }));
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "p1" }) }));
vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: () => (key) => key }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock("@/components/ImageGallery", () => ({ default: () => null }));
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/SectionAnchorNav", () => ({ default: () => null }));
vi.mock("@/lib/use-order-cart", () => ({ useOrderCart: () => ({ menu: null, pending: false, count: 0, openRequests: 0 }) }));
vi.mock("@/app/[locale]/producer/[id]/components/ContactCard", () => ({ default: () => null, HandoverLine: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/AssistantSidebar", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/OtherBusinesses", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/OwnerEditBar", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/ProducerHeader", () => ({ default: ({ children }) => <>{children}</> }));
vi.mock("@/app/[locale]/producer/[id]/components/ProducerSections", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/lib/section-nav", () => ({ getSectionNavItems: () => [] }));
vi.mock("@/app/[locale]/producer/[id]/components/StickyContactBar", () => ({
  default: ({ isBarVisible }) => {
    state.bar = isBarVisible;
    return null;
  },
}));
vi.mock("@/app/[locale]/producer/[id]/hooks/useStickyBar", () => ({ useStickyBar: () => ({ inlineCTARef: { current: null }, isBarVisible: false }) }));
vi.mock("@/app/[locale]/producer/[id]/hooks/useProducerData", () => ({
  useProducerData: () => ({ producer: state.producer, loading: false, similarProducers: [], nearbyProducers: [] }),
}));
vi.mock("@/app/[locale]/producer/[id]/hooks/useProducerActivities", () => ({
  useProducerActivities: () => ({ events: [], experiences: [], groupBuys: [], ready: true }),
}));

const { default: ProducerDetail } = await import("@/app/[locale]/producer/[id]/ProducerDetail");

const photo = "https://res.cloudinary.com/demo/image/upload/a.jpg";
const show = (over = {}, user = null) => {
  state.user = user;
  state.producer = { id: "p1", name: "משק", categories: [], images: [photo], logo_url: "https://cdn/logo.png", ...over };
  render(<ProducerDetail initialProducer={state.producer} />);
  const card = screen.getByTestId("business-card");
  return { card, logo: within(card).queryByTestId("business-logo") };
};

describe("the business card", () => {
  it("a visitor on a phone: over the photo, with the logo in the card", () => {
    const { card, logo } = show();
    expect(card.className).toContain("-mt-11");
    expect(logo).not.toBeNull();
  });

  it("from md there is no box under a photo, and nothing on the card traps the fixed alerts sheet", () => {
    const { card } = show();
    expect(card.className).toContain("md:contents");
    expect(card.className).not.toMatch(/\bz-|opacity|transform|container-type|overflow-hidden/);
  });

  it("no logo: no empty circle", () => {
    expect(show({ logo_url: null }).logo).toBeNull();
  });

  it("no photo: a box at every width, below the masthead, which has the logo and the name", () => {
    const { card, logo } = show({ images: [] });
    expect(card.className).not.toContain("-mt-11");
    expect(card.className).not.toContain("md:contents");
    expect(logo).toBeNull();
  });

  it("the owner's own page: the card does not cover the photo's pencil", () => {
    expect(show({}, { id: "u", producer_id: "p1" }).card.className).not.toContain("-mt-11");
  });

  it.each([
    ["no site orders: how the goods arrive stands with the facts", { offers_pickup: true }, true],
    ["no site orders and nothing said about it: no empty line", {}, false],
    ["site orders: the next pickup says it", { offers_pickup: true, takes_site_orders: true, products: [{ id: 1 }] }, false],
  ])("%s", (_name, over, shown) => {
    const { card } = show(over);
    expect(Boolean(within(card).queryByTestId("how-to-get"))).toBe(shown);
  });

  it.each([
    ["site orders: \"להזמנה\" shows from the start", true],
    ["no site orders: the bar waits for the button to leave", false],
  ])("%s", (_name, takes) => {
    show({ takes_site_orders: takes, products: [{ id: 1 }] });
    expect(state.bar).toBe(takes);
  });
});
