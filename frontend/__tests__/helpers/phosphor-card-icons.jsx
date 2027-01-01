/**
 * Phosphor glyphs a producer card can draw, as identifiable spans. For
 * `vi.mock("@phosphor-icons/react", async () => (await import("./helpers/phosphor-card-icons")).phosphorCardIcons)`.
 * Taken out of ProducerCard.test.jsx, which passed the 1,500-line cap.
 */
export const phosphorCardIcons = {
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Basket: () => null, ShoppingBagOpen: () => null,
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  CalendarBlank: (props) => <span data-testid="icon-calendar" {...props} />,
  MapPin: (props) => <span data-testid="icon-pin" {...props} />,
  PersonSimpleWalk: (props) => <span data-testid="icon-walk" {...props} />,
  CookingPot: () => null,
  Leaf: (props) => <span data-testid="leaf-icon" {...props} />,
  HeartStraight: ({ weight, ...props }) => (
    <span data-testid="icon-heart" data-weight={weight} {...props} />
  ),
  WhatsappLogo: (props) => <span data-testid="icon-whatsapp" {...props} />,
  Phone: (props) => <span data-testid="icon-phone" {...props} />,
  Globe: (props) => <span data-testid="icon-globe" {...props} />,
  EnvelopeSimple: (props) => <span data-testid="icon-email" {...props} />,
  // MEH-990: rating ★ glyph → Phosphor Star (Emoji LOCK).
  Star: (props) => <span data-testid="icon-star" {...props} />,
  // MEH-76 chunk 4 — S12 tier badge glyphs rendered by BadgeRow.
  SealCheck: (props) => <span data-testid="icon-seal" {...props} />,
  Note: (props) => <span data-testid="icon-note" {...props} />,
  // MEH-1459: Truck glyph in the "משלוחים בלבד" card badge (replaces 🚚).
  Truck: (props) => <span data-testid="icon-truck" {...props} />,
  // MEH-2676: OfferBadge chip glyph, asserted when the chip must stay.
  Gift: (props) => <span data-testid="icon-gift" {...props} />,
  // MEH-2584: BadgeRow now imports lib/chip-icons.js (badge glyphs).
  Package: () => null,
  Storefront: (props) => <span data-testid="icon-storefront" {...props} />, // MEH-2598: chip-icons on_site
  Certificate: () => null,
  Carrot: () => null,
  GrainsSlash: () => null,
  Barn: () => null,
  Medal: () => null,
  HandHeart: () => null,
  DropSlash: () => null,
  Cube: () => null,
  Clock: () => null,
  // 25/12: the category icon on a card with no photo (components/icons/CategoryIcons.jsx).
  FishSimple: () => null, Cheese: () => null, Bread: (props) => <span {...props} />, Egg: () => null,
  Jar: () => null, Pepper: () => null, Wine: () => null, HandSoap: () => null,
  FlowerLotus: () => null, CoffeeBean: () => null, BowlFood: () => null, Cake: () => null,
};
