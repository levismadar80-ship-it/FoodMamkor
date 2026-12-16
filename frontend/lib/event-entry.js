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

export function toEventEntry(row, tab, t) {
  const isExp = tab === "experiences";
  // MEH-2461: an organizer-owned event names its organizer with the approved
  // «מארגן: {name}» line; a business keeps the bare business name.
  const isOrganizerEvent = !isExp && row.owner_kind === "organizer" && row.producer_name;
  return {
    id: row.id,
    title: row.title,
    date: row.event_date,
    // MEH-4020: «בתיאום מראש» — the date is a placeholder, the row says so.
    byArrangement: isExp && Boolean(row.by_arrangement),
    time: row.event_time,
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
