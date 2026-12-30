/**
 * MEH-1408 — edit-tab hub-and-spoke group navigation.
 *
 * Covers the shell added over the existing accordion: the group hub (5 groups
 * since MEH-2433), entering a group (router.push with ?group, scroll:false),
 * the back-to-hub link, and
 * anchor→group deep-link resolution (#bio → profile group). The card bodies +
 * their own accordion behavior are covered by the per-card EditTab* suites and
 * EditUnsavedGuard; this file only exercises the group layer.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import EditPage from "@/app/[locale]/producer/dashboard/edit/page";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn() },
}));
const authStub = { user: { id: 1, role: "producer" }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authStub }));
const routerStub = { push: vi.fn(), replace: vi.fn() };
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => routerStub,
  usePathname: () => "/producer/dashboard/edit",
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
// The active group is read from ?group — drive it per test via `params`.
let params = {};
vi.mock("next/navigation", () => ({
  useSearchParams: () => ({ get: (k) => (k in params ? params[k] : null) }),
}));
vi.mock("@/components/ProductsSection", () => ({ default: () => null }));

const PROFILE = {
  id: 1,
  name: "משק",
  images: [],
  categories: [],
  products: [],
  has_physical_location: true,
  city: "",
  custom_questions: [],
  kashrut_badges: [],
  phone: "",
  primary_contact_method: "whatsapp",
};

const tHub = he.dashboard.producer.edit_accordion;

function mount() {
  render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <EditPage />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  params = {};
  window.location.hash = "";
  api.get.mockImplementation((url) =>
    url === "/producers/me"
      ? Promise.resolve({ data: PROFILE })
      : Promise.resolve({ data: [] }),
  );
  api.put.mockResolvedValue({ data: {} });
});

describe("Edit hub-and-spoke navigation (MEH-1408)", () => {
  // Until 29/12/2026 a failed read left the grey placeholder up for good.
  it("a failed read of the business says so, and «נסו שוב» opens the page", async () => {
    let fail = true;
    api.get.mockImplementation((url) => {
      if (url !== "/producers/me") return Promise.resolve({ data: [] });
      return fail ? Promise.reject(new Error("network")) : Promise.resolve({ data: PROFILE });
    });
    mount();
    const failed = await screen.findByTestId("edit-load-error");
    const again = within(failed).getByRole("button");
    fail = false;
    fireEvent.click(again);
    expect(await screen.findByTestId("edit-hub")).toBeInTheDocument();
  });

  // MEH-2433: five groups, in the order Sapir approved 27/10 (owner-dashboard
  // audit, finding 12). Asserting the ORDER, not just presence: the point of
  // the change was that products stopped being buried.
  it("renders the 5 group tiles + the Google profile tile as the default hub view, in the approved order", async () => {
    mount();
    await screen.findByTestId("edit-hub");

    expect(screen.getByTestId("edit-hub")).toBeVisible();
    const tiles = [...screen.getByTestId("edit-hub").querySelectorAll('[data-testid^="hub-card-"]')].map(
      (el) => el.getAttribute("data-testid").replace("hub-card-", ""),
    );
    // MEH-3723: «הפרופיל בגוגל» sits right after «קשר» (Sapir 22/11) and
    // opens its own page — a link, not a group.
    expect(tiles).toEqual(["profile", "products", "location", "contact", "google-profile", "trust"]);
    expect(screen.getByTestId("hub-card-google-profile").getAttribute("href")).toBe(
      "/producer/dashboard/google-profile",
    );
    expect(screen.getByTestId("hub-card-products")).toHaveTextContent(tHub.hub_group_products);
    // Group panels are mounted but hidden until entered.
    expect(screen.getByTestId("group-profile")).not.toBeVisible();
    expect(screen.getByTestId("group-contact")).not.toBeVisible();
    // The hub tile carries the locked Hebrew group name.
    expect(screen.getByTestId("hub-card-location")).toHaveTextContent(
      tHub.hub_group_location,
    );
  });

  // MEH-3723: the tool was open to a pending business in «כלים» (MEH-3641);
  // it stays open to her from the edit hub.
  it("a pending business also gets the Google profile tile", async () => {
    api.get.mockImplementation((url) =>
      url === "/producers/me"
        ? Promise.resolve({ data: { ...PROFILE, status: "pending" } })
        : Promise.resolve({ data: [] }),
    );
    mount();
    await screen.findByTestId("edit-hub");
    expect(screen.getByTestId("hub-card-google-profile").getAttribute("href")).toBe(
      "/producer/dashboard/google-profile",
    );
  });

  it("entering a group via a hub tile pushes ?group with scroll:false", async () => {
    mount();
    fireEvent.click(await screen.findByTestId("hub-card-contact"));
    expect(routerStub.push).toHaveBeenCalledWith(
      { pathname: "/producer/dashboard/edit", query: { group: "contact" } },
      { scroll: false },
    );
  });

  it("shows only the active group's cards and a back link when ?group is set", async () => {
    params.group = "profile";
    mount();
    await screen.findByTestId("group-profile");

    expect(screen.getByTestId("group-profile")).toBeVisible();
    expect(screen.getByTestId("edit-hub")).not.toBeVisible();
    expect(screen.getByTestId("group-contact")).not.toBeVisible();
    // profile cards visible; a contact card stays mounted but hidden.
    expect(screen.getByTestId("accordion-images")).toBeVisible();
    expect(screen.getByTestId("accordion-questions")).not.toBeVisible();
    expect(screen.getAllByTestId("hub-back").length).toBeGreaterThan(0);
  });

  // MEH-4467: the title was on the hub only.
  it.each(["profile", "products", "location", "contact", "trust"])("an open section says which one it is: %s", async (group) => {
    params.group = group;
    mount();
    const open = await screen.findByTestId(`group-${group}`);
    const headings = screen.getAllByRole("heading", { level: 1 }); // hidden ones are not counted
    expect(headings.map((h) => h.textContent)).toEqual([he.dashboard.producer.edit_accordion[`hub_group_${group}`]]);
    expect(open).toContainElement(headings[0]);
  });

  it("the back link returns to the hub via push (Back = hub on mobile)", async () => {
    params.group = "profile";
    mount();
    await screen.findByTestId("group-profile");
    // Every group wrapper reuses the same back link; the visible one is profile.
    fireEvent.click(screen.getAllByTestId("hub-back")[0]);
    expect(routerStub.push).toHaveBeenCalledWith(
      { pathname: "/producer/dashboard/edit" },
      { scroll: false },
    );
  });

  it("resolves a #bio deep link to the profile group (replace, no hub entry)", async () => {
    window.location.hash = "#bio";
    mount();
    await waitFor(() =>
      expect(routerStub.replace).toHaveBeenCalledWith(
        { pathname: "/producer/dashboard/edit", query: { group: "profile" } },
        { scroll: false },
      ),
    );
  });

  // MEH-3790: #hours opens the one «שעות» card again (MEH-2142 had removed the
  // business-level hours card, and this test then asserted the hash was inert).
  // #order-window and #special-hours are sections of that card now: each opens
  // it and scrolls to its own section, so an old link lands where it pointed.
  it.each([
    ["hours", "hours"],
    ["order-window", "order-window"],
    ["special-hours", "special-hours"],
  ])("a #%s deep link opens the «שעות» card and scrolls to #%s", async (hash, target) => {
    const scrollSpy = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollSpy;
    window.requestAnimationFrame = (cb) => cb();
    params.group = "location";
    window.location.hash = `#${hash}`;
    mount();
    await waitFor(() =>
      expect(screen.getByTestId("accordion-hours")).toHaveAttribute("aria-expanded", "true"),
    );
    await waitFor(() => expect(scrollSpy).toHaveBeenCalled());
    expect(scrollSpy.mock.contexts.map((el) => el.id)).toContain(target);
    expect(routerStub.replace).not.toHaveBeenCalled();
  });

  // MEH-2058: ProfileCompletenessCard's "location" checklist step now deep-links
  // to #locations (LocationsEditor) instead of the deleted LocationCard's
  // #location. Discriminating: before ANCHOR_TO_KEY/KEY_TO_GROUP/KEY_TO_ANCHOR
  // registered "locations", this hash resolved to no key and applyHash returned
  // early (the same silent no-op #location now falls into) — the accordion
  // would never reach aria-expanded="true" and this assertion would time out.
  it("opens + scrolls the card for an in-group #locations deep link", async () => {
    const scrollSpy = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollSpy;
    window.requestAnimationFrame = (cb) => cb();
    params.group = "location";
    window.location.hash = "#locations";
    mount();
    await waitFor(() =>
      expect(screen.getByTestId("accordion-locations")).toHaveAttribute(
        "aria-expanded",
        "true",
      ),
    );
    expect(scrollSpy).toHaveBeenCalled();
    expect(routerStub.replace).not.toHaveBeenCalled();
  });

  // MEH-2063: "שינוי שם העסק" moved from first to last in the profile group —
  // renaming is a rare, request-based action that belongs below the content
  // cards edited every week, not above them.
  it("MEH-2063: business-name card is LAST in the profile group order", async () => {
    params.group = "profile";
    mount();
    const group = await screen.findByTestId("group-profile");
    const accordionIds = Array.from(
      group.querySelectorAll('[data-testid^="accordion-"]'),
    ).map((el) => el.getAttribute("data-testid"));
    expect(accordionIds[accordionIds.length - 1]).toBe("accordion-business-name");
    // Still present, just no longer first.
    expect(accordionIds[0]).not.toBe("accordion-business-name");
    expect(accordionIds).toContain("accordion-business-name");
  });

  it("MEH-2063: a #business-name deep link still resolves and opens the card (anchorId unchanged)", async () => {
    const scrollSpy = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollSpy;
    window.requestAnimationFrame = (cb) => cb();
    params.group = "profile";
    window.location.hash = "#business-name";
    mount();
    await waitFor(() =>
      expect(screen.getByTestId("accordion-business-name")).toHaveAttribute(
        "aria-expanded",
        "true",
      ),
    );
    expect(scrollSpy).toHaveBeenCalled();
    // Already in the profile group — no group switch needed.
    expect(routerStub.replace).not.toHaveBeenCalled();
  });

  // MEH-2433: which cards each group holds, in order. Every group is listed,
  // so a card that lands in the wrong group (or in two) fails here by name.
  it.each([
    ["profile", ["images", "categories", "bio", "owner-story", "business-name"]],
    // MEH-2729: one «תגים» card in place of dietary-scope + grass-fed.
    // MEH-3785: the offer moved to its own page under «כלים».
    ["products", ["products", "pricing", "tags"]],
    ["location", ["locations", "delivery", "hours"]], // MEH-3790: one «שעות» card
    ["contact", ["contact-channels", "questions", "payment-info"]], // MEH-3035
    ["trust", ["trust"]],
  ])("the %s group holds exactly %j", async (g, cards) => {
    mount();
    const panel = await screen.findByTestId(`group-${g}`);
    const ids = [...panel.querySelectorAll('[data-testid^="accordion-"]')].map((el) =>
      el.getAttribute("data-testid").replace("accordion-", ""),
    );
    expect(ids).toEqual(cards);
  });

  // The three anchors MEH-2433 moved or registered: each must route to the
  // products group, not to its old home (location / trust) or nowhere.
  it.each(["tags", "dietary-scope", "grass-fed"])(
    "MEH-2433: a #%s deep link opens the products group",
    async (anchor) => {
      window.location.hash = `#${anchor}`;
      mount();
      await waitFor(() =>
        expect(routerStub.replace).toHaveBeenCalledWith(
          { pathname: "/producer/dashboard/edit", query: { group: "products" } },
          { scroll: false },
        ),
      );
    },
  );

  // An old link that still names the trust group (where both cards lived
  // before MEH-2433) must follow the anchor, not the stale ?group.
  it.each(["dietary-scope", "grass-fed"])(
    "MEH-2433: ?group=trust#%s moves to the products group",
    async (anchor) => {
      params.group = "trust";
      window.location.hash = `#${anchor}`;
      mount();
      await waitFor(() =>
        expect(routerStub.replace).toHaveBeenCalledWith(
          { pathname: "/producer/dashboard/edit", query: { group: "products" } },
          { scroll: false },
        ),
      );
    },
  );

  it("composes license + kashrut as one unified trust card (no separate cards)", async () => {
    params.group = "trust";
    mount();
    const trust = await screen.findByTestId("accordion-trust");
    fireEvent.click(trust); // open the unified card

    const L = he.dashboard.producer.license;
    const K = he.dashboard.producer.kashrut;
    expect(screen.getByText(L.heading)).toBeInTheDocument();
    expect(screen.getByText(K.heading)).toBeInTheDocument();
    // The old standalone license/kashrut accordions no longer exist.
    expect(screen.queryByTestId("accordion-license")).not.toBeInTheDocument();
    expect(screen.queryByTestId("accordion-kashrut")).not.toBeInTheDocument();
  });
});
