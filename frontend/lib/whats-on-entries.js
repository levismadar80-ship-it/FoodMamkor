// @ts-check
/**
 * Module:   whats-on-entries
 * Purpose:  The four public offer lists (events, experiences, group buys,
 *           surprise bags) read into ONE row shape: key, type, title, href, at,
 *           image, who, city, price. The home strip and the swipe cards of
 *           «הפתיעו אותי» draw the same offers, so they read them here.
 * Touches:  GET /events/upcoming, /experiences, /group-buys, /rescue/offers
 *           (public; the paths are in lib/whats-on-feeds.js).
 * Does NOT: word a date, a price or a label (each screen does), or order rows.
 * Related:  components/HomeWhatsOn.jsx, lib/surprise-deck.js.
 * History:  MEH-2859 · MEH-2962 (written in HomeWhatsOn.jsx) · 02/01/2027
 *           (moved here as it was, with `endsAt` and `full` added).
 */
import { fewPlacesLeft, noPlacesLeft } from "@/lib/event-entry";
import { z } from "zod";

import api from "@/lib/api";
// Review #3726 / MEH-2859: a group buy's `deadline` is a NAIVE datetime: no UTC
// validator on GroupBuyOut, so the JSON carries no `Z` and `new Date()` reads it
// as the VISITOR's local time. Rescue closed the same hole at the schema instead
// (schemas/rescue.py `UtcDatetimeOut`).
import { parseNaiveUtc } from "@/lib/dates";
// The DST-aware Israel-wall-clock → instant converter, already used to build
// calendar files. An event's `event_time` is a wall clock in Israel, so this is
// what makes its sort key a real instant rather than one offset by 2-3h.
import { israelLocalToUtcStamp } from "@/lib/event-ics";
import { agorotToShekels } from "@/lib/money";
import { israelNowParts } from "@/lib/order-window-status";
import { rescueOfferPath } from "@/lib/producer-path";
import { WHATS_ON_FEEDS } from "@/lib/whats-on-feeds";

const HHMM_LENGTH = 5;
/** An event or a workshop is «over» when its day is, whatever its hour. */
const LAST_MINUTE = "23:59";
const MINUTES_PER_HOUR = 60;

/**
 * Israel-local HH:MM for an instant. A pickup window is a fact about a shop in
 * Israel, so it is never read in the visitor's own zone.
 *
 * Built on `israelNowParts`, one of the two sanctioned Israel-clock owners
 * (scripts/checks/israel-clock-guard.sh), rather than on a local
 * `Intl.DateTimeFormat` — which is what lib/rescue.js:90 does and what that
 * guard warns about there.
 *
 * Worth knowing when reading that guard: it greps for the zone name written
 * out as a timeZone option, so a private formatter that reached the zone
 * through a constant would have slipped past it. This file imports the owner
 * instead of relying on that gap. (Written around the pattern rather than
 * quoting it, for the reason rtl.md gives about z-index tokens in prose: a
 * comment that contains the pattern becomes a phantom finding of its own.)
 */
function israelTime(at) {
  if (!at) return null;
  const { minutes } = israelNowParts(at);
  const hours = String(Math.floor(minutes / MINUTES_PER_HOUR)).padStart(2, "0");
  return `${hours}:${String(minutes % MINUTES_PER_HOUR).padStart(2, "0")}`;
}

/** "18:30:00" → "18:30". A row with no time renders its date instead. */
function hhmm(value) {
  return typeof value === "string" && value.length >= HHMM_LENGTH ? value.slice(0, HHMM_LENGTH) : null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ICS_STAMP = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;

/**
 * An Israel wall clock (`event_date` + `event_time`) → the instant it names.
 *
 * Every row in this strip is reduced to a real instant before it is sorted or
 * formatted, so neither the order nor the rendered date depends on the zone of
 * the machine doing the rendering. An earlier version of this file keyed the
 * wall clock AS IF it were UTC and documented a "~3h" error as an accepted
 * cost; that is not a cost worth taking when the DST-aware converter is one
 * import away.
 *
 * A date with no time is left at UTC midnight. Read back in Israel's zone
 * that is 02:00/03:00 the SAME day, so the rendered date is right and the row
 * sorts at the start of its own day, which is what a day-only row means.
 */
function israelWallClockInstant(dateIso, time) {
  if (typeof dateIso !== "string" || !ISO_DATE.test(dateIso)) return null;
  if (!time) return parseNaiveUtc(dateIso);
  const parts = ICS_STAMP.exec(israelLocalToUtcStamp(dateIso, time));
  if (!parts) return null;
  const at = new Date(`${parts[1]}-${parts[2]}-${parts[3]}T${parts[4]}:${parts[5]}:${parts[6]}Z`);
  return Number.isNaN(at.getTime()) ? null : at;
}

// Rule 19: validate before consuming. One schema per source, naming only the
// fields a row reads — zod strips the rest, so a payload that grows a field
// does not fail here, while a payload missing a title or a date drops that ROW
// (the parse fails for it alone) instead of rendering a row with holes in it.
const Id = z.union([z.string(), z.number()]);
// MEH-2962: everything a card adds (picture, business, town, category, price)
// is `.nullish()` — a row is dropped for a missing title or date, never for a
// missing picture.
const Price = z.union([z.number(), z.string()]).nullish();
const Text = z.string().nullish();
const DatedSchema = z.object({
  id: Id,
  title: z.string().min(1),
  event_date: z.string(),
  event_time: z.string().nullish(),
  // MEH-4020: a by-arrangement workshop's date is a placeholder.
  by_arrangement: z.boolean().nullish(),
  category: Text,
  city: Text,
  image_url: Text,
  // events
  producer_id: Id.nullish(),
  producer_name: Text,
  owner_image_url: Text,
  price: Price,
  // MEH-4423: «מחיר בפנייה» — events and experiences alike.
  price_on_request: z.boolean().nullish(),
  // What lib/event-entry.js reads to say «full» or «3 places left».
  spots_left: z.number().nullish(),
  max_participants: z.number().nullish(),
  registration_method: Text,
  is_active: z.boolean().optional(),
  sessions: z.array(z.object({ spots_left: z.number().nullish() })).nullish(),
  // experiences
  price_per_person: Price,
  host: z.object({ producer_id: Id.nullish(), producer_name: Text, name: Text }).nullish(),
});
const GroupBuySchema = z.object({
  id: Id,
  title: z.string().min(1),
  deadline: z.string(),
  producer_id: Id.nullish(),
  producer_name: Text,
  producer_image_url: Text,
  city: Text,
  price_per_unit_group: Price,
  price_per_unit_regular: Price,
});
const BasketSchema = z.object({
  id: Id,
  date: z.string(),
  pickup_start: z.string().nullish(),
  pickup_end: z.string().nullish(),
  price_agorot: z.number().nullish(),
  producer: z.object({
    id: Id.nullish(),
    // The card links to the business page by it — without it in the schema
    // z.object strips it and every card falls back to /producer/{id}.
    slug: Text,
    name: z.string().min(1),
    city: Text,
    image_url: Text,
    // MEH-4340: shown on the photo's corner (CardPicture).
    logo_url: Text,
  }),
});

/** A price that is a positive number, else null (free / unknown). */
function positive(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The four types, in no particular order — `interleaveWhatsOn` decides what
 * reaches the screen.
 *
 * Only `/events/upcoming` takes a `limit`. The other three are narrowed
 * server-side by RECENCY (upcoming / open / today) but not by VOLUME: each
 * returns every matching row in full to render at most WHATS_ON_MAX_CARDS here. Capping
 * them needs a `limit` parameter on those endpoints, which is a backend change
 * and outside this card — stated so the next reader does not mistake "already
 * narrowed" for "already small".
 *
 * `at` is a real instant on every row, never a raw API string: see
 * `israelWallClockInstant` and `parseNaiveUtc` above for why that matters.
 */
export const WHATS_ON_SOURCES = Object.freeze([
  {
    type: "event",
    ...WHATS_ON_FEEDS.event,
    schema: DatedSchema,
    toEntry: (row) => ({
      key: `event-${row.id}`,
      type: "event",
      title: row.title,
      href: `/events/${row.id}`,
      at: israelWallClockInstant(row.event_date, row.event_time),
      time: hhmm(row.event_time),
      day: row.event_date,
      category: row.category || null,
      // The event's own photo, else its owner's first photo (MEH-2546).
      image: row.image_url || row.owner_image_url || null,
      who: row.producer_name || null,
      plate: row.producer_name || null,
      city: row.city || null,
      seedId: row.producer_id ?? row.id,
      sellerId: row.producer_id ?? null,
      price: positive(row.price),
      priceOnRequest: Boolean(row.price_on_request), // MEH-4423
      full: noPlacesLeft(row),
      few: fewPlacesLeft(row),
      endsAt: israelWallClockInstant(row.event_date, LAST_MINUTE),
    }),
  },
  {
    type: "experience",
    ...WHATS_ON_FEEDS.experience,
    schema: DatedSchema,
    toEntry: (row) => ({
      key: `experience-${row.id}`,
      type: "experience",
      title: row.title,
      href: `/experiences/${row.id}`,
      // MEH-4020: no date → no «when», so the strip drops it (loadSource).
      at: row.by_arrangement ? null : israelWallClockInstant(row.event_date, row.event_time), // guard-ok: the workshop's own flag, not a business's
      time: hhmm(row.event_time),
      day: row.event_date,
      category: row.category || null,
      // MEH-3894: the host business's photo when the experience has none.
      image: row.image_url || row.owner_image_url || null,
      who: row.host?.producer_name || row.host?.name || null,
      plate: row.host?.producer_name || row.host?.name || null,
      city: row.city || null,
      seedId: row.id,
      sellerId: row.host?.producer_id ?? null,
      price: positive(row.price_per_person),
      priceOnRequest: Boolean(row.price_on_request), // MEH-4423
      full: noPlacesLeft(row),
      few: fewPlacesLeft(row),
      endsAt: israelWallClockInstant(row.event_date, LAST_MINUTE),
    }),
  },
  {
    type: "groupBuy",
    ...WHATS_ON_FEEDS.groupBuy,
    schema: GroupBuySchema,
    toEntry: (row) => ({
      key: `groupBuy-${row.id}`,
      type: "groupBuy",
      title: row.title,
      href: `/group-buys/${row.id}`,
      // parseNaiveUtc, NOT new Date(): the deadline carries no zone, so a bare
      // parse renders a visitor in Israel the WRONG DAY for any cut-off
      // between midnight and 03:00. See the import note at the top.
      at: parseNaiveUtc(row.deadline),
      endsAt: parseNaiveUtc(row.deadline),
      // «עד DD.MM» — never a time, and never a countdown (MEH-2859 AC).
      time: null,
      image: row.producer_image_url || null,
      who: row.producer_name || null,
      plate: row.producer_name || null,
      city: row.city || null,
      seedId: row.producer_id ?? row.id,
      sellerId: row.producer_id ?? null,
      price: positive(row.price_per_unit_group),
      priceWas: positive(row.price_per_unit_regular),
    }),
  },
  {
    type: "rescue",
    ...WHATS_ON_FEEDS.rescue,
    schema: BasketSchema,
    // MEH-3586: a bag has its own page now — the card opens it, as a Too Good
    // To Go card opens the bag. Its name is the business's — a bag has no
    // title of its own.
    toEntry: (row) => {
      // pickup_start DOES carry a zone (schemas/rescue.py:256 UtcDatetimeOut),
      // but it goes through the same parser as the deadline so no row in this
      // file depends on which of the two shapes an endpoint happens to send.
      const at = parseNaiveUtc(row.pickup_start) ?? parseNaiveUtc(row.date);
      return {
        key: `rescue-${row.id}`,
        type: "rescue",
        title: row.producer.name,
        href: rescueOfferPath(row) || "/rescue",
        at,
        time: israelTime(row.pickup_start ? at : null),
        timeEnd: israelTime(parseNaiveUtc(row.pickup_end)),
        endsAt: parseNaiveUtc(row.pickup_end) ?? at,
        day: row.date,
        image: row.producer.image_url || null,
        // MEH-4340 (Sapir 05/12): the business's logo with its main photo.
        logo: row.producer.logo_url || null,
        // The card's title IS the business, so the line under it is the town
        // — and a basket with no photo gets the seed alone, not the business
        // name on the plate and again as the title right under it.
        who: null,
        plate: null,
        city: row.producer.city || null,
        seedId: row.producer.id ?? row.id,
        sellerId: row.producer.id ?? null,
        price: positive(row.price_agorot) ? agorotToShekels(row.price_agorot) : null,
      };
    },
  },
]);

/**
 * A list body → its entries, or null when the body is not a list. MEH-4110:
 * the same parse for the browser's read and for the server's seed.
 */
export function toEntries(source, data) {
  const rows = z.array(z.unknown()).safeParse(data);
  if (!rows.success) return null;
  return rows.data
    .map((row) => {
      const parsed = source.schema.safeParse(row);
      if (!parsed.success) return null;
      const entry = source.toEntry(parsed.data);
      // A row whose date could not be turned into an instant has nothing to
      // sort by and nothing to show in the «when» column, so it is dropped
      // rather than rendered with a hole or sorted to the end by accident.
      return entry.at ? entry : null;
    })
    .filter(Boolean);
}

/** One source → its entries. Any failure is null (nothing learned), never a throw. */
export async function loadSource(source) {
  try {
    const res = await api.get(source.endpoint, source.params ? { params: source.params } : undefined);
    return toEntries(source, res?.data);
  } catch {
    // A quiet strip and an unreachable backend look the same to a reader, and
    // neither is an error she did anything about. The nav gates take the same
    // silent path (lib/use-hub-nav-gate.js:101-103).
    return null;
  }
}
