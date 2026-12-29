/**
 * A number the server owns is read from lib/server-constants.json, not typed
 * again beside a note that names its owner.
 *
 * Fails when a named number in lib/, components/ or app/ has a comment that
 * points at the server («the server's 1..14», «catalog.py MAX») and is not in
 * STAYS with its reason; or when a name in STAYS is gone.
 *
 * Why: 28/12/2026, 42 such copies stood on the site and nothing compared them.
 * One had drifted: a saved delivery address could hold 500 letters here, and
 * the order route takes 300.
 *
 * Fix: add the value to scripts/shared_constants.py, run it, and read
 * SHARED.<name>. Does NOT see: a copy with no comment, a number inside a text
 * (TextFactsMatchCode.test.js), or two copies on the site itself.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const FRONTEND = path.resolve(__dirname, "..");

/** «file NAME» → why the number stays. */
const STAYS = {
  "app/[locale]/admin/settings/PasskeySettings.jsx APPROVAL_KEPT_MS": "the site's own wait, longer or shorter than the server's on purpose",
  "app/[locale]/group-buys/[id]/GroupBuyDetailClient.jsx QTY_MIN": "the site's own number; the note only mentions the server",
  "app/[locale]/map/MapClient.jsx NEAR_ME_RADIUS_KM": "the site's own number; the note only mentions the server",
  "app/[locale]/producer/dashboard/edit/cards/DescriptionCard.jsx HIGHLIGHT_MS": "the site's own number; the note only mentions the server",
  "app/[locale]/producer/dashboard/edit/cards/FaqFromSite.jsx READ_TIMEOUT_MS": "the site's own wait, longer or shorter than the server's on purpose",
  "app/[locale]/producer/dashboard/group-buys/page.js NOTE_MIN_LETTERS": "compared by GroupBuyNoteLetterContract.test.js",
  "app/[locale]/producers/page.jsx CATALOG_REVALIDATE_SECONDS": "the site's own number; the note only mentions the server",
  "app/[locale]/staff-invite/StaffInviteClient.jsx UNREADABLE": "the site's own number; the note only mentions the server",
  "components/OwnerPasskeyCard.jsx TICKET_MS": "the site's own wait, longer or shorter than the server's on purpose",
  "components/PhoneVerifyCard.jsx OTP_TTL_MS": "to move: a copy of the server's number",
  "components/ReviewCardCanvas.jsx MAX_PAGES": "the site's own number; the note only mentions the server",
  "components/ReviewsSection.jsx DISTRIBUTION_MIN": "the site's own number; the note only mentions the server",
  "components/dashboard/orders/OrderSettingsCard.jsx CUSTOM_DEFAULT_DAYS": "to move: a copy of the server's number",
  "components/dashboard/orders/OrderSettingsCard.jsx DEFAULT_HORIZON_DAYS": "to move: a copy of the server's number",
  "lib/api.js UPLOAD_TIMEOUT_MS": "the site's own wait, longer or shorter than the server's on purpose",
  "lib/catalog-complete.js CATALOG_PAGE_MAX": "to move: a copy of the server's number",
  "lib/claim-token.js CODE_NOTE_MAX_AGE_MS": "the site's own wait, longer or shorter than the server's on purpose",
  "lib/cloudinary.js PREVIEW_WIDTH": "the site's own number; the note only mentions the server",
  "lib/cloudinary.js R2_WIDE_WIDTH": "the site's own number; the note only mentions the server",
  "lib/landing-listing.js SIBLING_REVALIDATE_S": "the site's own number; the note only mentions the server",
  "lib/listing-supply.js REQUEST_TIMEOUT_MS": "the site's own wait, longer or shorter than the server's on purpose",
  "lib/listing-supply.js SUPPLY_PAUSE_MS": "the site's own number; the note only mentions the server",
  "lib/owner-assistant-store.js KEEP_MESSAGES": "to move: a copy of the server's number",
  "lib/presence-read.js SITE_SCAN_TIMEOUT_MS": "the site's own wait, longer or shorter than the server's on purpose",
  "lib/pricing-calculator.js EXEMPT_DEALER_CEILING_ILS": "compared by the yearly check beside the backend constant",
  "lib/rating-gate.js RATING_PRIOR_MEAN": "compared by RatingPriorParity.test.js",
};

const POINTS_AT_SERVER = /\b[a-z_]+\.py\b|[Tt]he server's|[Tt]he server (?:reads|takes|keeps)|\bbackend\b/;
const LONGEST_NOTE = 12;

/** Names of the typed numbers whose own comment points at the server. Pure, so a control can break it. */
export function typedServerNumbers(source) {
  const lines = source.split("\n");
  return lines.flatMap((line, i) => {
    const m = line.match(/^\s*(?:export )?const ([A-Z][A-Z0-9_]+) = [0-9][0-9_. *]*;(.*)/);
    if (!m) return [];
    let from = i;
    while (from > 0 && /^\s*(\/\/|\*|\/\*)/.test(lines[from - 1])) from -= 1;
    const note = i - from > LONGEST_NOTE - 1 ? "" : lines.slice(from, i).join(" ");
    return POINTS_AT_SERVER.test(`${m[2]} ${note}`) ? [m[1]] : [];
  });
}

function found() {
  return ["lib", "components", "app"].flatMap((dir) =>
    fs
      .readdirSync(path.join(FRONTEND, dir), { recursive: true })
      .map((f) => `${dir}/${String(f).replaceAll("\\", "/")}`)
      .filter((f) => /\.jsx?$/.test(f) && !f.includes("/generated/") && fs.statSync(path.join(FRONTEND, f)).isFile())
      .flatMap((f) => typedServerNumbers(fs.readFileSync(path.join(FRONTEND, f), "utf8")).map((name) => `${f} ${name}`)),
  );
}

describe("control: a typed copy of a server number is seen", () => {
  it("a note above it", () => expect(typedServerNumbers("// The server's 1..14.\nconst TRANSIT_MAX = 14;")).toEqual(["TRANSIT_MAX"]));
  it("a note beside it", () => expect(typedServerNumbers("const MAX_ZONES = 20; // limits.py")).toEqual(["MAX_ZONES"]));
  it("read from the shared file", () => expect(typedServerNumbers("// The server's 1..14.\nconst TRANSIT_MAX = SHARED.x;")).toEqual([]));
  it("a number of the site's own", () => expect(typedServerNumbers("// Rows on one screen.\nconst ROWS = 8;")).toEqual([]));
});

describe("no typed copy of a number the server owns", () => {
  it("each one left is in STAYS with its reason", () => expect(found().sort()).toEqual(Object.keys(STAYS).sort()));
});
