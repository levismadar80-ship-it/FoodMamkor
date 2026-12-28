import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

// MEH-4181: the draft preview hands the page its own event list (the public
// /events leaves a draft out), so the page must not ask the activities hook
// to refresh by producer id — that refresh would replace the list with [].
// Cells: activitiesFixed on (draft preview) / off (every other caller).

const seen = [];
const producer = { id: "draft-1", name: "משק השקדים", images: [], categories: [] };

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "p1" }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key, useLocale: () => "he" }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/components/ImageGallery", () => ({ default: () => null }));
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
  useProducerData: () => ({ producer, loading: false, similarProducers: [], nearbyProducers: [] }),
}));
vi.mock("@/app/[locale]/producer/[id]/hooks/useProducerActivities", () => ({
  useProducerActivities: (args) => {
    seen.push(args);
    return { events: args.initial?.events ?? [], experiences: [], groupBuys: [], recipes: [], ready: true };
  },
}));
vi.mock("@/app/[locale]/producer/[id]/hooks/useStickyBar", () => ({
  useStickyBar: () => ({ inlineCTARef: { current: null }, isBarVisible: false }),
}));

import ProducerDetail from "@/app/[locale]/producer/[id]/ProducerDetail";

const initial = { events: [{ id: "ev-1" }], experiences: [], groupBuys: [] };

describe("ProducerDetail activitiesFixed (MEH-4181)", () => {
  it("on: the hook gets no producer id, so it never refreshes the given list", () => {
    seen.length = 0;
    render(<ProducerDetail initialProducer={producer} initialActivities={initial} activitiesFixed />);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((a) => a.producerId === null)).toBe(true);
    expect(seen.at(-1).initial).toBe(initial);
  });

  it("off (control): the same page asks the hook to refresh by the producer's id", () => {
    seen.length = 0;
    render(<ProducerDetail initialProducer={producer} initialActivities={initial} />);
    expect(seen.at(-1).producerId).toBe("draft-1");
  });
});
