import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, within, cleanup } from "@testing-library/react";
import { renderToString } from "react-dom/server";

// MEH-3019: on a phone the business page shows «→ חזרה» instead of the
// breadcrumb; on a desktop nothing changes. jsdom applies no CSS, so the
// phone/desktop split is read off the responsive classes that carry it
// (`hidden lg:block` on the breadcrumb, `lg:hidden` on the back link) — the
// rendered pixels are checked by the 390 / 1280 screenshots and mobile VRT.
// Cells: arrival (direct / from inside the site / from the map) × (phone / desktop).

const state = { producer: null, activitiesReady: true };

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "p1" }) }));
vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: () => (key) => key }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
// Sapir 22/12: «חזרה למפה» is a round arrow on the photo, handed to the
// gallery as `backButton`; the stand-in renders it in a slot of its own.
vi.mock("@/components/ImageGallery", () => ({
  default: ({ backButton }) => <div data-testid="gallery-back-slot">{backButton || null}</div>,
}));
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/SectionAnchorNav", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/ContactCard", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/AssistantSidebar", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/OtherBusinesses", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/OwnerEditBar", () => ({ default: () => null }));
vi.mock("@/app/[locale]/producer/[id]/components/ProducerHeader", () => ({ default: () => null }));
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
  useProducerActivities: () => ({ events: [], experiences: [], groupBuys: [], ready: state.activitiesReady }),
}));
vi.mock("@/app/[locale]/producer/[id]/hooks/useStickyBar", () => ({
  useStickyBar: () => ({ inlineCTARef: { current: null }, isBarVisible: false }),
}));

import ProducerDetail from "@/app/[locale]/producer/[id]/ProducerDetail";

function arrive({ canGoBack, search = "" }) {
  window.history.replaceState(null, "", `/producer/p1${search}`);
  Object.defineProperty(window, "navigation", { configurable: true, value: { canGoBack } });
  state.producer = { id: "p1", name: "מאפיית הגבעה", images: [], categories: [{ id: "bakery", name: "מאפים" }] };
  render(<ProducerDetail />);
  return within(screen.getByTestId("producer-breadcrumb-block"));
}

const classesOf = (el) => el.className.split(/\s+/);

afterEach(() => {
  cleanup();
  state.activitiesReady = true;
  delete window.navigation;
});

// 13/12 the trail went; 15/12 (Sapir, MEH-3080) it came back on a computer
// only, and no «→ חזרה» button on any width; only «חזרה למפה» on a map arrival.
describe("business page: trail on a computer, no «→ חזרה» button (MEH-3080)", () => {
  it("the trail renders, desktop only, with the category crumb", () => {
    const block = arrive({ canGoBack: true });
    const nav = block.getByTestId("breadcrumb-nav");
    expect(nav.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "lg:block"]));
    expect(block.getByRole("link", { name: "מאפים" })).toBeTruthy();
  });

  it("direct arrival: no back link at all, on either screen", () => {
    const block = arrive({ canGoBack: false });
    expect(block.queryByTestId("history-back")).toBeNull();
    expect(screen.queryByTestId("back-to-map")).toBeNull();
  });

  it("arrival from inside the site: still no «→ חזרה» button", () => {
    const block = arrive({ canGoBack: true });
    expect(block.queryByTestId("history-back")).toBeNull();
    expect(block.queryByRole("button")).toBeNull();
  });

  it("arrival from the map: «חזרה למפה» on both screens, and no «→ חזרה» beside it", () => {
    const block = arrive({ canGoBack: true, search: "?from=map" });
    const toMap = within(screen.getByTestId("gallery-back-slot")).getByRole("link", { name: "producer.detail.back_to_map" });
    expect(toMap.getAttribute("href")).toBe("/map");
    expect(toMap.getAttribute("data-testid")).toBe("back-to-map");
    expect(classesOf(toMap).some((c) => c === "hidden" || c === "lg:hidden")).toBe(false);
    expect(block.queryByTestId("history-back")).toBeNull();
  });

  it("arrival from the map: the arrow is on the photo, not a row above it (Sapir 22/12)", () => {
    const block = arrive({ canGoBack: true, search: "?from=map" });
    expect(block.queryByTestId("back-to-map")).toBeNull();
    expect(screen.getAllByTestId("back-to-map")).toHaveLength(1);
  });

  it("the block itself carries no phone margin, so a direct arrival leaves no gap", () => {
    arrive({ canGoBack: false });
    const cls = classesOf(screen.getByTestId("producer-breadcrumb-block"));
    expect(cls.filter((c) => /^m[bty]?-/.test(c))).toEqual([]);
  });
});

// MEH-3819: the client route (/producer/<id>) paints once its events,
// experiences and group buys answered, so they never land above the reviews a
// moment later; a server-rendered page never trades its HTML for the loading line.
describe("business page waits for its activity lists only on the client route (MEH-3819)", () => {
  const producer = { id: "p1", name: "מאפיית הגבעה", images: [], categories: [] };

  it("client route: the loading line until the lists answered, then the page", () => {
    state.producer = producer;
    state.activitiesReady = false;
    const { rerender } = render(<ProducerDetail />);
    expect(screen.getByText("producer.detail.loading_fresh")).toBeTruthy();
    expect(screen.queryByTestId("producer-breadcrumb-block")).toBeNull();
    state.activitiesReady = true;
    rerender(<ProducerDetail />);
    expect(screen.queryByText("producer.detail.loading_fresh")).toBeNull();
    expect(screen.getByTestId("producer-breadcrumb-block")).toBeTruthy();
  });

  it("server-rendered page: painted at once, even before the lists answered", () => {
    state.producer = producer;
    state.activitiesReady = false;
    render(<ProducerDetail initialProducer={producer} />);
    expect(screen.queryByText("producer.detail.loading_fresh")).toBeNull();
    expect(screen.getByTestId("producer-breadcrumb-block")).toBeTruthy();
  });
});

// MEH-3856: the server cannot read ?from=map, so it paints the «חזרה למפה» row
// tagged data-from-map-only; the pre-hydration script flags <html> and CSS
// hides the row when the flag is absent. After hydration React decides.
describe("«חזרה למפה» is in the server HTML, then React keeps it or drops it (MEH-3856)", () => {
  it("server render: the row is in the HTML, tagged for the pre-hydration CSS", () => {
    state.producer = { id: "p1", name: "מאפיית הגבעה", images: [], categories: [] };
    const html = renderToString(<ProducerDetail />);
    expect(html).toContain('data-testid="back-to-map"');
    expect(html).toContain("data-from-map-only");
  });

  it("after hydration with no ?from=map: no row and no tagged element", () => {
    arrive({ canGoBack: true });
    expect(screen.queryByTestId("back-to-map")).toBeNull();
    expect(document.querySelector("[data-from-map-only]")).toBeNull();
  });

  it("after hydration with ?from=map: the row stays, untagged", () => {
    arrive({ canGoBack: true, search: "?from=map" });
    const toMap = screen.getByTestId("back-to-map");
    expect(toMap.closest("[data-from-map-only]")).toBeNull();
  });
});
