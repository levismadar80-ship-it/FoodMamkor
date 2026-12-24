/**
 * MEH-4467: a struck number says «this was the price». A surprise bag's worth is
 * the business's estimate of what is inside, so no screen strikes it; a single
 * item has a real regular price, so it is struck.
 *
 * 1. Behaviour: RescueRowPrice, for a bag and for an item.
 * 2. Guard: a file that reads a worth (worthAgorot) and draws <StruckPrice> or
 *    hands OfferCard a struck `worth` must branch on the item, so a new screen
 *    that strikes every worth goes red.
 * Blind spot: a file that branches on the item and still strikes the bag's side.
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import fs from "node:fs";
import path from "node:path";

import he from "@/messages/he.json";
import RescueRowPrice from "@/components/rescue/RescueRowPrice";

const show = (offer) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <RescueRowPrice offer={offer} testId="p" priceClass="font-bold" />
    </NextIntlClientProvider>,
  );

describe("RescueRowPrice", () => {
  it("a bag: the worth in words, nothing struck, the sentence read once", () => {
    const { container } = show({ price_agorot: 1500, value_min_agorot: 4500 });
    expect(container.textContent).toBe("שווי 45\u00A0₪, משלמים 15\u00A0₪");
    expect(container.querySelector("s, .sr-only, [aria-hidden]")).toBeNull();
  });

  it("an item: its regular price is struck", () => {
    const { container } = show({ price_agorot: 1500, value_min_agorot: 4500, item_name: "עוגה" });
    expect(container.querySelector("s").textContent).toBe("45\u00A0₪");
    expect(screen.getByTestId("p-price").textContent).toBe("15\u00A0₪");
  });

  it("no worth above the price: the price alone", () => {
    const { container } = show({ price_agorot: 1500, value_min_agorot: 1500 });
    expect(container.textContent).toBe("15\u00A0₪");
  });
});

const ROOT = path.resolve(__dirname, "..");
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : walk(p);
    return /\.(jsx?|tsx?)$/.test(e.name) ? [p] : [];
  });
/** @param {string} src */
const strikesEveryWorth = (src) =>
  src.includes("worthAgorot(") && /<StruckPrice|<OfferCard/.test(src) && !src.includes("item_name");

describe("no screen strikes a bag's worth", () => {
  it("the check sees a screen that does", () => {
    expect(strikesEveryWorth("const w = worthAgorot(o); return <StruckPrice>{w}</StruckPrice>;")).toBe(true);
  });

  it("every screen that reads a worth and strikes tells an item from a bag", () => {
    const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)));
    const readers = files.filter((f) => fs.readFileSync(f, "utf8").includes("worthAgorot("));
    expect(readers.length).toBeGreaterThanOrEqual(3);
    expect(readers.filter((f) => strikesEveryWorth(fs.readFileSync(f, "utf8")))).toEqual([]);
  });
});
