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
    "app/[locale]/order/[id]/OrderProgress.jsx", // an order waiting in its bag: the step's picture, Sapir's OK 27/12
    "app/[locale]/producer/dashboard/tools/page.js",
    "app/[locale]/rescue/[offerId]/RescueOfferPage.jsx",
    "components/AlertPrefsPanel.jsx",
    "components/SearchOffers.jsx",
    "components/rescue/BagRow.jsx",
    "lib/chip-icons.js",
    "lib/owner-choice-lists.js",
  ],
  // MEH-4467 (Sapir 30/12/2026): one shape for each. HeartStraight,
  // EnvelopeSimple and PencilSimple are the ones the site uses; the
  // admin's own screens keep theirs.
  Heart: ["app/[locale]/admin/analytics/page.js", "app/[locale]/admin/users/page.js"],
  Envelope: [],
  Pencil: [],
  // A chat bubble reads as the site's assistant or a talk with a person, never
  // as a button to WhatsApp, which is WhatsappLogo (1/1/2027: it stood on
  // «שאלה» of an event and on the WhatsApp alerts switch). What each file
  // means by it is beside its name.
  ChatCircle: [],
  ChatCircleText: [
    "components/BusinessChatAfterAnswer.jsx", // a business reached by phone, mail or a site
    "components/join/JoinBenefits.jsx", // customers talk to you, in any channel
    "components/join/JoinFeatures.jsx", // the same
    "components/join/PresenceResult.jsx", // replies to reviews
    "components/producer/RequestReviewCard.jsx", // a review
  ],
  ChatText: ["components/SupportContactSheet.jsx"], // our contact form
  ChatsCircle: ["app/[locale]/admin/AdminLayoutClient.jsx", "components/producer/AiVisibilityCard.jsx"], // answers of AI chats
  CurrencyCircleDollar: ["app/[locale]/admin/experiences/page.js"],
};

// Every symbol the site draws (Sapir 30/12/2026: choose by meaning, not by
// picture). A new one stops here first: look for its meaning in docs/DESIGN.md
// «Icons» and use that symbol; only a meaning with no symbol yet gets a row
// there and its name here.
const KNOWN = new Set(`
  Armchair ArrowCounterClockwise ArrowDown ArrowLeft ArrowRight ArrowSquareOut ArrowUp
  ArrowUpLeft ArrowsClockwise ArrowsDownUp ArrowsOut Bank Barn Basket Bell BellRinging BellSlash
  BookOpenText BowlFood Bread Cake CalendarBlank CalendarCheck CalendarPlus CalendarStar
  Camera CaretDown CaretLeft CaretRight CaretUp Carrot Certificate ChartLine ChartLineUp
  ChatCircleSlash ChatCircleText ChatText ChatsCircle Check CheckCircle Cheese
  ChefHat Circle ClipboardText Clock ClockCounterClockwise CoffeeBean Compass Confetti
  CookingPot Copy Cow CreditCard Crosshair Cube CurrencyCircleDollar Cursor DeviceMobile
  DotsSixVertical DotsThree DotsThreeVertical DownloadSimple DropSlash Egg EnvelopeSimple
  Export Eye EyeSlash FacebookLogo Faders FileArrowUp Fingerprint FishSimple Flame FlowerLotus
  ForkKnife Gauge Gear GearSix Gift Globe GraduationCap GrainsSlash HandHeart HandSoap Handbag
  Heart HeartStraight HourglassSimple House HouseLine IdentificationCard Image ImageBroken ImageSquare
  Images Info InstagramLogo Jar Leaf Lifebuoy Lightbulb LinkBreak List ListChecks
  Lock LockSimple MagnifyingGlass MapPin MapPinLine MapTrifold Medal Megaphone Minus Money
  NavigationArrow Note NotePencil Package PaperPlaneTilt Path Pause PauseCircle PencilSimple Pepper
  PersonSimpleWalk Phone PhoneCall Plant Play PlugsConnected Plus Printer Prohibit Question
  Quotes Receipt Robot Rows Seal SealCheck ShareNetwork ShieldCheck ShoppingBagOpen
  ShoppingCartSimple SignIn SignOut Sparkle SquaresFour Stamp Star StarHalf StarOfDavid
  Storefront Table Tag Target TextAa ThumbsUp Ticket TiktokLogo Timer Trash Tree Truck User UserCircle
  UserPlus Users UsersFour UsersThree VideoCamera Wallet Warning WarningCircle WhatsappLogo Wheelchair
  WifiSlash Wine Wrench X XCircle YoutubeLogo
  Baby BagSimple Buildings Car Cookie Dog Fish Flask GlobeX Grains Shrimp Sun Toilet Umbrella
`.trim().split(/\s+/));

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
const used = new Set();
for (const f of ["app", "components", "lib"].flatMap((d) => walk(path.join(ROOT, d)))) {
  const names = new Set(imported(fs.readFileSync(f, "utf8")));
  for (const name of names) used.add(name);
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
    expect([...users.get(name)].sort(), "see docs/DESIGN.md \"Icons\" for the symbol of each meaning").toEqual([...files].sort());
  });

  it("a symbol new to the site is chosen by its meaning first", () => {
    const why = "look for the meaning in docs/DESIGN.md \"Icons\"; a new meaning gets a row there and its name in KNOWN";
    expect([...used].filter((name) => !KNOWN.has(name)), why).toEqual([]);
    expect([...KNOWN].filter((name) => !used.has(name)), "no longer drawn: take it out of KNOWN").toEqual([]);
  });
});
