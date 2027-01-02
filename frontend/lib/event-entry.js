// @ts-check
/**
 * toEventEntry — normalizes an event OR experience API row into the one shape
 * EventEntryRow renders. Plain module (no "use client"): the organizer page is
 * a server component and builds its rows here too (MEH-2547).
 */
// Normalize an event OR experience row into one shape the rail renderer
// understands. Field names diverge between the two APIs; the accent
// ("green" event / "gold" experience) drives the species styling.
import { findExperienceCategory } from "./event-categories";
import { comingDate } from "./event-date-filter";
import { eventWhen } from "./event-when";

/** «נשארו N מקומות» is said at this many places or fewer (approved 4/11), on the row and on the page. */
export const FEW_SPOTS = 3;

/**
 * No place left to sign up for: the event's one pool of places, or every date
 * of a workshop that has dates (MEH-3441: each date has its own places). An
 * event people just come to has no sign-up to be full, one by arrangement has
 * no date to be full on, and a cancelled one says so on its page. Same rule as the page's sign-up button (RegistrationCta).
 * @param {{ max_participants?: number | null, spots_left?: number | null, is_active?: boolean,
 *   registration_method?: string | null, by_arrangement?: boolean, sessions?: Array<{ spots_left?: number | null }> | null }} row
 */
export function noPlacesLeft(row) {
  if (row.registration_method === "none" || row.is_active === false) return false;
  if (row.sessions?.length) return row.sessions.every((s) => s.spots_left === 0);
  return !row.by_arrangement && row.max_participants != null && row.spots_left === 0;
}

/**
 * How many places are left when they are few, or null. Only the row's own pool:
 * a workshop with dates has places for each date, and its page says which.
 * @param {Parameters<typeof noPlacesLeft>[0]} row
 */
export function fewPlacesLeft(row) {
  if (row.registration_method === "none" || row.is_active === false || row.by_arrangement || row.sessions?.length) return null;
  if (row.max_participants == null || !row.spots_left || row.spots_left > FEW_SPOTS) return null;
  return row.spots_left;
}

/** «היום» / «מחר» for the row's date, or null. A recurring workshop with no dates keeps its first one, so it is never named.
 * @param {any} row @param {any} next the row dated by its next date @param {string | null} today */
function nearDay(row, next, today) {
  if (!today || row.by_arrangement || (row.is_recurring && !row.sessions?.length)) return null;
  const when = eventWhen(next.event_date, today);
  return when === "today" || when === "tomorrow" ? when : null;
}

/** The row dated by its next date from `today`, or as it came with no day. @param {any} row @param {string | null} today */
const datedFrom = (row, today) => (today ? comingDate(row, today) : row);

/**
 * @param {any} row   an /events or /experiences row
 * @param {string} tab "events" | "experiences"
 * @param {any} t     the list's translator
 * @param {string | null} [today] Israel's day ("YYYY-MM-DD"). Given, a workshop
 *   row is dated by its next date from that day on; left out, the row keeps its
 *   own date. Never read from the clock here: under `cacheComponents` a client
 *   component that reads the clock while a page is prerendered is dropped from
 *   the server HTML, and /events and /experiences failed the build that way
 *   (MEH-4467). A client caller passes useIsraelToday(), which gives the
 *   server's render time while hydrating (lib/use-israel-today.js).
 */
export function toEventEntry(row, tab, t, today = null) {
  const isExp = tab === "experiences";
  // MEH-2461: an organizer-owned event names its organizer with the approved
  // «מארגן: {name}» line; a business keeps the bare business name.
  const isOrganizerEvent = !isExp && row.owner_kind === "organizer" && row.producer_name;
  // A recurring workshop shows its next coming date on every card.
  const next = datedFrom(row, today);
  return {
    id: row.id,
    title: row.title,
    date: next.event_date,
    // MEH-4020: «בתיאום מראש» — the date is a placeholder, the row says so.
    byArrangement: isExp && Boolean(row.by_arrangement),
    time: next.event_time,
    endTime: row.end_time ?? null, // MEH-2469
    // MEH-2666: the experience page names the host's business (MEH-2476);
    // the list row matches it and falls back to her name only without one.
    who: isExp
      ? row.host?.producer_name || row.host?.name
      : isOrganizerEvent
        ? t("organizer_line", { name: row.producer_name })
        : row.producer_name,
    city: row.city,
    // MEH-2476: a recurring experience names its schedule in the meta line,
    // so the date rail reads as the first occasion, not the only one.
    // MEH-3898: a course says so, with its number of meetings.
    schedule: isExp && row.is_recurring
      ? row.recurring_schedule?.trim() || null
      : isExp && row.course_meetings?.length
        ? t("course_meetings", { count: row.course_meetings.length }) || null
        : null,
    // an older experience row stores the English key («workshop»);
    // the row chip shows the Hebrew value the other rows carry.
    category: isExp ? findExperienceCategory(row.category)?.key ?? row.category : row.category,
    price: isExp ? row.price_per_person : row.price,
    // MEH-4423: «מחיר בפנייה» — the row says so instead of the free label.
    priceOnRequest: Boolean(row.price_on_request),
    noPlaces: noPlacesLeft(row), // MEH-4467
    fewPlaces: fewPlacesLeft(row),
    nearDay: nearDay(row, next, today),
    description: row.description,
    accent: isExp ? "gold" : "green",
    href: isExp ? `/experiences/${row.id}` : `/events/${row.id}`,
    // MEH-2468: the cover image the owner uploaded (EventForm, MEH-988) —
    // until now it showed only on the event page itself.
    image: row.image_url || null,
    // MEH-2546: the owner photo the row falls back to when the event has
    // none (Meetup shows the group cover the same way). The API picks it
    // once per event (event_fallback_image), so the row and the event page
    // show the same photo; on the owner's own page too, where the browser
    // used to pick another one (MEH-3892), and tapping a row swapped it.
    // MEH-3894: the experience API sends the host business's photo too.
    ownerImage: row.owner_image_url || null,
    // MEH-3009: experiences carry the host's initial too, so every row with a
    // picture is marked the same way.
    ownerInitial:
      Array.from(((isExp ? row.host?.producer_name || row.host?.name : row.producer_name) || "").trim())[0] ?? "",
  };
}
