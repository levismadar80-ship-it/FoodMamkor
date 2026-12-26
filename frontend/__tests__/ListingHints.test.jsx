/**
 * MEH-4467: the forms where a business writes a price say that it includes
 * VAT, and the forms where it writes about a product say what the word
 * «אורגני» needs, only once that word is typed.
 *
 * The second half walks the source: a new form with a customer price or a
 * product text that lacks its hint fails here.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import { OrganicHint, PriceVatHint } from "@/components/dashboard/ListingHints";
import he from "@/messages/he.json";

const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he}>{ui}</NextIntlClientProvider>);

describe("the hints", () => {
  it("the price hint is always there", () => {
    show(<PriceVatHint />);
    expect(screen.getByText(he.listing_hints.price_vat)).toBeInTheDocument();
  });

  it.each([[["לחם", "מקמח מלא"]], [[null, undefined, ""]]])("%j: no organic hint", (texts) => {
    show(<OrganicHint texts={texts} />);
    expect(screen.queryByTestId("organic-hint")).toBeNull();
  });

  it.each([["עגבניות אורגניות"], ["מארז ירקות אורגניים"], ["תות אורגני"], ["Organic tomatoes"]])("«%s»: the hint shows, announced", (name) => {
    show(<OrganicHint texts={[name, null]} />);
    expect(screen.getByRole("status")).toHaveTextContent(he.listing_hints.organic);
  });
});

const FORMS = {
  "components/ProductsSection.jsx": { price: 2, organic: 2 },
  "components/EventForm.jsx": { price: 1, organic: 1 },
  "components/ExperienceForm.jsx": { price: 1, organic: 1 },
  "app/[locale]/producer/dashboard/group-buys/page.js": { price: 1, organic: 1 },
  "components/dashboard/RescuePublishForm.jsx": { price: 1, organic: 0 },
  "components/dashboard/RescueRoutineEditor.jsx": { price: 1, organic: 0 },
  "components/dashboard/RescueItemFields.jsx": { price: 0, organic: 1 },
  "app/[locale]/producer/dashboard/edit/cards/DescriptionCard.jsx": { price: 0, organic: 1 },
  "app/[locale]/producer/dashboard/edit/cards/OwnerStoryCard.jsx": { price: 0, organic: 1 },
};
const count = (file, tag) => readFileSync(path.resolve(__dirname, "..", file), "utf8").split(`<${tag}`).length - 1;

describe("every listing form carries its hint", () => {
  it.each(Object.entries(FORMS))("%s", (file, want) => {
    expect({ price: count(file, "PriceVatHint"), organic: count(file, "OrganicHint") }).toEqual(want);
  });
});
