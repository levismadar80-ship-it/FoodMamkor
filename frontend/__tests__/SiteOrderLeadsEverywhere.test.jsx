/**
 * MEH-4692 — one check across every place that shows a business's contact
 * button: at a business that takes orders on the site, none of them leads
 * with the contact (WhatsApp) where ordering is possible.
 *
 * Why one check: MEH-4001 moved the contact card and the sticky bar to
 * «להזמנה», but each surface chose its button on its own, and the product
 * sheet was missed (Sapir 16/12: the sheet offered only «שאלו בוואטסאפ»).
 *
 * Two parts:
 *  1. Behaviour — each business-page surface, rendered for the same
 *     site-ordering business, leads with ordering and shows no loud contact.
 *  2. Registry — every file that renders a business's primary contact must
 *     be listed below: covered by part 1, or exempt with the reason. A new
 *     surface that is in neither fails here, so it cannot ship unchecked.
 *     (Source text on purpose: the question is "which files render it", which
 *     no render answers — testing.md MEH-3531 allows a registry read.)
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

vi.mock("next-intl", async () => {
  const messages = (await import("../messages/he.json")).default;
  const lookup = (key) => key.split(".").reduce((o, k) => (o == null ? undefined : o[k]), messages);
  return {
    useLocale: () => "he",
    useFormatter: () => ({ dateTime: () => "" }),
    useTranslations: (ns) => (key) => {
      const v = lookup(ns ? `${ns}.${key}` : key);
      return typeof v === "string" ? v : key;
    },
  };
});
vi.mock("next/image", () => ({ default: (props) => <span role="img" aria-label={props.alt} /> }));
vi.mock("@/lib/contact-tracking", () => ({
  markWhatsAppClickedLocal: vi.fn(),
  pingWhatsAppBeacon: vi.fn(),
  trackContactClick: vi.fn(),
  trackPrimaryCtaClick: vi.fn(),
}));

// The recipe page's hero and report buttons need a signed-in context; they
// have their own tests and are not what this check is about.
vi.mock("@/components/SaveButton", () => ({ default: () => null }));
vi.mock("@/components/ShareButton", () => ({ default: () => null }));
vi.mock("@/components/ReportButton", () => ({ default: () => null }));

import ContactCard from "@/app/[locale]/producer/[id]/components/ContactCard";
import StickyContactBar from "@/app/[locale]/producer/[id]/components/StickyContactBar";
import ProductSheet from "@/components/public/ProductSheet";
import RecipeDetail from "@/components/public/RecipeDetail";

const product = { id: 11, name: "חלה", price_min: 28 };
const business = {
  id: 7,
  name: "מאפיית בדיקה",
  phone: "0501234567",
  primary_contact_method: "whatsapp",
  takes_site_orders: true,
  slug: "maafiyat-bdika",
  products: [product],
};
const recipe = { id: "r1", title: "חלה מתוקה", ingredients: "- קמח", instructions: "1. לשים" };
const orderable = { id: "11", name: "חלה", in_stock: true, price_agorot: 2800 };

beforeEach(() => {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});

// Each surface: how it renders for the business above, the element that says
// "order here", and every element that would be the loud contact button.
const SURFACES = {
  "app/[locale]/producer/[id]/components/ContactCard.jsx": {
    render: () => render(<ContactCard producer={business} isVacation={false} />),
    leads: "site-order-cta",
    loud: ["primary-contact-button"],
  },
  "app/[locale]/producer/[id]/components/StickyContactBar.jsx": {
    render: () => render(<StickyContactBar producer={business} isVacation={false} isBarVisible />),
    leads: "sticky-site-order-cta",
    loud: ["sticky-primary-cta"],
  },
  "components/public/ProductSheet.jsx": {
    render: () =>
      render(
        <ProductSheet
          product={product}
          producer={business}
          onClose={() => {}}
          order={{ orderable, picks: {}, onChange: () => {} }}
        />,
      ),
    leads: "product-sheet-order",
    loud: ["product-sheet-wa-cta", "product-sheet-cta"],
  },
  // Sapir 21/12: the recipe page names one business, and leads with
  // ordering when that business takes orders on the site.
  "components/public/RecipeDetail.jsx": {
    render: () => render(<RecipeDetail recipe={recipe} producer={business} relatedProducts={[]} />),
    leads: "recipe-site-order-cta",
    loud: ["primary-contact-button"],
  },
};

// Files that render a business's contact but are not a place to order from,
// with why. Adding a file here is a decision: write the reason.
const EXEMPT = {
  "components/PrimaryContactButton.jsx": "the button itself; its callers are listed here",
  "components/HandoverChooser.jsx": "picks the WhatsApp line for a caller; renders no button of its own",
  "components/ContactCtaVariants.jsx": "icon and colour per channel; no decision",
  "components/WhatsAppQuestionChips.jsx": "questions to the business, not ordering",
  "components/public/OrderBar.jsx": "the order bar itself; the contact is the round icon beside \"להזמנה\"",
  "components/public/OrderSheet.jsx": "the order window itself; the contact shows only when no time is open to order for",
  "components/public/OrderSheetAllergy.jsx": "a question before ordering: words inside one line of the order window, not a button (MEH-4467)",
  "components/public/NoOpenTimes.jsx": "only names the button in its header; renders none",
  "app/[locale]/cart/CartBusinessCard.jsx": "the cart, already ordering; the contact shows only when no time is open to order for",
  "app/[locale]/order/[id]/OrderBusinessLinks.jsx": "after an order exists: contact about that order",
  "app/[locale]/order/[id]/OrderProblemHelp.jsx": "after an order exists: help with a problem",
  "app/[locale]/order/[id]/OrderPickupDay.jsx": "after an order exists: \"הגעתי\" / \"אאחר קצת\" on pickup day (MEH-4773)",
  "app/[locale]/experiences/[id]/ExperienceDetailClient.jsx":
    "a workshop: WhatsApp only for the waitlist when full; registration follows the method the host chose",
  "app/[locale]/organizers/[slug]/page.js": "an event organiser's page, not a business that takes orders",
  "app/[locale]/map/components/MapPickedCardExtras.jsx":
    "map card: one small contact icon beside a card that opens the business page (Sapir 11/12, MEH-4622)",
  "components/CardFulfillmentLine.jsx":
    "list card text label, not a button; names WhatsApp or the business's site only when the business takes no site orders (MEH-4652, precedence in ProducerCard.test.jsx)",
};

describe("site orders lead on every business-page surface (MEH-4692)", () => {
  for (const [file, s] of Object.entries(SURFACES)) {
    it(`${file}: leads with ordering, no loud contact button`, () => {
      s.render();
      expect(screen.getByTestId(s.leads)).toBeInTheDocument();
      for (const id of s.loud) expect(screen.queryByTestId(id)).toBeNull();
    });
  }
});

describe("every file that renders a business's contact is checked or exempt", () => {
  const ROOT = join(__dirname, "..");
  const USES = /\b(PrimaryContactButton|ContactCircle|getPrimaryContactHref|getPrimaryContactLabel|getPrimaryMethod|getResolvedMethod|contactHref)\b/;
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        if (name === "node_modules" || name === "__tests__") continue;
        walk(p);
      } else if (/\.(jsx?|tsx?)$/.test(name) && USES.test(readFileSync(p, "utf8"))) {
        files.push(relative(ROOT, p).split("\\").join("/"));
      }
    }
  };
  walk(join(ROOT, "app"));
  walk(join(ROOT, "components"));
  // The owner's own screens never face a buyer.
  const buyerFacing = files.filter((f) => !/\/(dashboard|admin)\//.test(f));

  it("the scan found the surfaces it should (control)", () => {
    for (const f of Object.keys(SURFACES)) expect(buyerFacing).toContain(f);
  });

  it("no buyer-facing file is in neither list", () => {
    const unlisted = buyerFacing.filter((f) => !(f in SURFACES) && !(f in EXEMPT));
    expect(unlisted).toEqual([]);
  });

  it("no listed file is stale", () => {
    for (const f of [...Object.keys(SURFACES), ...Object.keys(EXEMPT)]) expect(buyerFacing).toContain(f);
  });
});
