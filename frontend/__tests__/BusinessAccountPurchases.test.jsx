// MEH-3691 (04/12, Sapir): an account that owns a business reads «הקניות שלי»
// for what it bought, so the row is not taken for the business's incoming
// orders (those live in the dashboard). A plain customer keeps «ההזמנות שלי».
// Shown red (PR body): labelKeyFor returning surface.labelKey always.
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import he from "../messages/he.json";
import { NAV_ITEMS, labelKeyFor } from "@/lib/nav-registry";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => (ns ? `${ns}.${key}` : key),
}));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  Link: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/LanguageToggle", () => ({ LanguageNames: () => null, default: () => null }));
vi.mock("@/lib/use-my-orders-nav-gate", () => ({ useMyOrdersNavGate: () => true }));

import AccountSheet from "@/components/AccountSheet";

const myOrders = NAV_ITEMS.find((i) => i.id === "myOrders");
const owner = { id: "u1", name: "רות", role: "producer", producer_id: "p1" };
const customer = { id: "u2", name: "דנה", role: "consumer" };

describe("«הקניות שלי» for a business account", () => {
  it("the registry gives both menus the business label, and he.json says it", () => {
    for (const surface of [myOrders.surfaces.headerMenu, myOrders.surfaces.accountSheet]) {
      expect(labelKeyFor(surface, owner)).toBe("my_orders.title_business");
      expect(labelKeyFor(surface, customer)).toBe("my_orders.title");
      expect(labelKeyFor(surface, null)).toBe("my_orders.title");
    }
    expect(he.my_orders.title_business).toBe("הקניות שלי");
    expect(he.my_orders.title).toBe("ההזמנות שלי");
  });

  it("an item with no business label keeps its own for an owner", () => {
    const favorites = NAV_ITEMS.find((i) => i.id === "favorites");
    expect(labelKeyFor(favorites.surfaces.accountSheet, owner)).toBe(favorites.surfaces.accountSheet.labelKey);
  });

  it("the account sheet shows an owner «הקניות שלי» and a customer «ההזמנות שלי»", () => {
    const { unmount } = render(<AccountSheet open onClose={() => {}} user={owner} logout={() => {}} />);
    expect(screen.getByText("my_orders.title_business").closest("a").getAttribute("href")).toBe("/my-orders");
    expect(screen.queryByText("my_orders.title")).toBeNull();
    unmount();
    render(<AccountSheet open onClose={() => {}} user={customer} logout={() => {}} />);
    expect(screen.getByText("my_orders.title")).toBeTruthy();
    expect(screen.queryByText("my_orders.title_business")).toBeNull();
  });
});

describe("ownsBusiness (MEH-3691, the one client test)", () => {
  it("true only for the account's own business", async () => {
    const { ownsBusiness } = await import("@/lib/own-business");
    expect(ownsBusiness({ producer_id: "p1" }, "p1")).toBe(true);
    expect(ownsBusiness({ producer_id: "p1" }, "p2")).toBe(false);
    expect(ownsBusiness({ producer_id: null }, null)).toBe(false);
    expect(ownsBusiness({}, undefined)).toBe(false);
    expect(ownsBusiness(null, "p1")).toBe(false);
  });
});
