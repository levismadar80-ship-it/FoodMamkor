/**
 * MEH-4821 (Sapir 25/12/2026): one symbol, one meaning, for the shopping
 * symbols people mix up. Until then a cart meant «group buy», a square bag
 * meant «my cart», and surprise bags had two symbols. The list of meanings is
 * docs/DESIGN.md «Icons»; this test holds the code to it. A new file that
 * really shows one of these things is added here with what it shows.
 *
 * Controls: the matcher must see a known import, and the walk must reach a
 * known file, so an empty walk cannot pass as clean.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

// symbol → the only files that may import it.
const ALLOWED = {
  // The customer's own cart.
  ShoppingCartSimple: [
    "app/[locale]/cart/CartClient.jsx",
    "components/BottomNavCart.jsx",
    "components/HeaderCartLink.jsx",
    "components/join/JoinCompareScene.jsx",
  ],
  // Reads as a second cart: a group buy is UsersThree, a delivery is Truck.
  ShoppingCart: [],
  // The square bag reads as a box at 20px: a business's orders are Basket.
  ShoppingBag: [],
  // Surprise bags.
  ShoppingBagOpen: [
    "app/[locale]/map/components/MapRescueRow.jsx",
    "app/[locale]/producer/dashboard/rescue/counter-card/page.js",
    "app/[locale]/producer/dashboard/tools/page.js",
    "app/[locale]/rescue/[offerId]/RescueOfferPage.jsx",
    "components/AlertPrefsPanel.jsx",
    "components/BottomNav.jsx",
    "components/ListingHubTabs.jsx",
    "components/SearchOffers.jsx",
    "components/join/JoinFeatures.jsx",
    "components/rescue/BagRow.jsx",
    "components/rescue/RescueList.jsx",
    "lib/chip-icons.js",
  ],
};

const PHOSPHOR = /import\s*\{([^}]*)\}\s*from\s*["']@phosphor-icons\/react(?:\/ssr)?["']/g;

/** Phosphor names a source imports; its `…Icon` alias counts as the same one. */
const imported = (src) =>
  [...src.matchAll(PHOSPHOR)].flatMap((m) =>
    m[1].split(",").map((n) => n.trim().split(" ")[0].replace(/Icon$/, "")).filter(Boolean));

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(jsx?|tsx?)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const users = new Map(Object.keys(ALLOWED).map((name) => [name, []]));
for (const f of ["app", "components", "lib"].flatMap((d) => walk(path.join(ROOT, d)))) {
  const names = new Set(imported(fs.readFileSync(f, "utf8")));
  for (const [name, list] of users) {
    if (names.has(name)) list.push(path.relative(ROOT, f).split(path.sep).join("/"));
  }
}

describe("a shopping symbol keeps one meaning", () => {
  it("control: the matcher sees plain, aliased, renamed and SSR imports", () => {
    expect(imported('import { X, ShoppingCart } from "@phosphor-icons/react";')).toContain("ShoppingCart");
    expect(imported('import { ShoppingCartIcon as Cart } from "@phosphor-icons/react/ssr";')).toEqual(["ShoppingCart"]);
    expect(imported('import { ShoppingCartSimple } from "@phosphor-icons/react";')).not.toContain("ShoppingCart");
  });

  it.each(Object.entries(ALLOWED))("%s is imported only where it means what it says", (name, files) => {
    expect([...users.get(name)].sort(), "see docs/DESIGN.md «Icons» for the symbol of each meaning").toEqual([...files].sort());
  });
});
