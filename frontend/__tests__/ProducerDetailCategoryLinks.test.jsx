import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

// MEH-2406: one category, one target, on the business page. The breadcrumb
// crumb used to link /?category=<id> (the home feed) while the header meta line
// linked /producers?category=<id>. Both now go to the canonical listing.
// Cells: (category → crumb links the listing) · (no category → no crumb).
// MEH-4605: the crumb names the category page (/producers/<slug>) when the
// server's count says it exists, and the header gets the same target.

const state = { producer: null };

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "p1" }) }));
vi.mock("next-intl", () => ({ useLocale: () => "he",
  // `has` → false: categoryLabel shows the row's own name (a slug is set below).
  useTranslations: () => Object.assign((key) => key, { has: () => false }),
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/components/ImageGallery", () => ({ default: () => null }));
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/SectionAnchorNav", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/ContactCard", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/AssistantSidebar", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/OtherBusinesses", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/OwnerEditBar", () => ({ default: () => null }));
const header = { props: null };
vi.mock("@/app/[locale]/producer/[id]/components/ProducerHeader", () => ({
  default: (props) => {
    header.props = props;
    return null;
  },
}));
vi.mock("@/app/[locale]/producer/[id]/components/ProducerSections", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/lib/section-nav", () => ({ getSectionNavItems: () => [] }));
vi.mock("@/app/[locale]/producer/[id]/components/StickyContactBar", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/hooks/useProducerData", () => ({
  useProducerData: () => ({
    producer: state.producer,
    loading: false,
    similarProducers: [],
    nearbyProducers: [],
  }),
}));
// MEH-3819: the activity lists are their own hook; answered and empty here.
vi.mock("@/app/[locale]/producer/[id]/hooks/useProducerActivities", () => ({
  useProducerActivities: () => ({ events: [], experiences: [], groupBuys: [], ready: true }),
}));
vi.mock("@/app/[locale]/producer/[id]/hooks/useStickyBar", () => ({
  useStickyBar: () => ({ inlineCTARef: { current: null }, isBarVisible: false }),
}));

import ProducerDetail from "@/app/[locale]/producer/[id]/ProducerDetail";
import { categoryHref } from "@/lib/region-pages";

function crumbsFor(producer, props = {}) {
  state.producer = { id: "p1", name: "מאפיית הגבעה", images: [], ...producer };
  render(<ProducerDetail {...props} />);
  return within(screen.getByTestId("producer-breadcrumb-block"));
}

describe("business page category links (MEH-2406)", () => {
  it("the breadcrumb category crumb links the /producers listing, not the home feed", () => {
    const crumbs = crumbsFor({ categories: [{ id: "bakery", name: "מאפים" }] });
    const crumb = crumbs.getByRole("link", { name: "מאפים" });
    expect(crumb.getAttribute("href")).toBe("/producers?category=bakery");
  });

  it("matches the header meta link target exactly (one helper owns it)", () => {
    const crumbs = crumbsFor({ categories: [{ id: "dairy & co", name: "מחלבה" }] });
    expect(crumbs.getByRole("link", { name: "מחלבה" }).getAttribute("href")).toBe(
      categoryHref({ id: "dairy & co" }, null),
    );
    expect(header.props.primaryCategoryHref).toBe(categoryHref({ id: "dairy & co" }, null));
  });

  it("MEH-4605: the category page when the server's count clears the gate — crumb and header alike", () => {
    const crumbs = crumbsFor(
      { categories: [{ id: 3, slug: "bakery", name: "מאפים" }] },
      { initialCategoryTotals: { 3: 6 } },
    );
    expect(crumbs.getByRole("link", { name: "מאפים" }).getAttribute("href")).toBe("/producers/bakery");
    expect(header.props.primaryCategoryHref).toBe("/producers/bakery");
  });

  it("MEH-4605: under the gate (the category page is a 404) the crumb keeps the listing", () => {
    const crumbs = crumbsFor(
      { categories: [{ id: 3, slug: "bakery", name: "מאפים" }] },
      { initialCategoryTotals: { 3: 4 } },
    );
    expect(crumbs.getByRole("link", { name: "מאפים" }).getAttribute("href")).toBe("/producers?category=3");
  });

  // MEH-3080: «בית» alone says what the logo says, so no trail is drawn.
  it("no category → no trail at all (it would be «בית» alone)", () => {
    const crumbs = crumbsFor({ categories: [] });
    expect(crumbs.queryByTestId("breadcrumb-nav")).toBeNull();
    expect(crumbs.queryAllByRole("link")).toHaveLength(0);
  });
});
