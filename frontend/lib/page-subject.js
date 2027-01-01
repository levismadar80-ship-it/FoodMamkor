// @ts-check
/**
 * Module:   page-subject
 * Purpose:  What a server page tells the site assistant it is about (MEH-4821):
 *           a guide or an organizer. Apart from lib/assistant-subject.js, which
 *           is a client module and cannot be called on the server.
 * Related:  components/AssistantSubject.jsx takes the result.
 */

/**
 * @param {string} key the guide's key in backend/app/data/chat_guides.json
 * @param {string} title
 * @returns {import("@/lib/assistant-subject").AssistantSubject}
 */
export const guideSubject = (key, title) => ({ kind: "guide", id: key, name: title, prompts: [{ id: "guide_main" }] });

// What lib/contact-method.js reads to choose a channel, all shown on the page.
const CONTACT_FIELDS = [
  "phone", "primary_contact_method", "contact_email", "website", "instagram", "facebook",
  "tiktok", "whatsapp_group", "external_order_form", "reservation_url",
];

/**
 * @param {any} organizer GET /organizers/{slug}
 * @returns {import("@/lib/assistant-subject").AssistantSubject}
 */
export const organizerSubject = (organizer) => ({
  kind: "organizer",
  id: String(organizer.id),
  name: organizer.name,
  prompts: organizer.upcoming_events?.length ? [{ id: "next_date" }] : [],
  contact: {
    id: String(organizer.id),
    name: organizer.name,
    ...Object.fromEntries(CONTACT_FIELDS.filter((f) => organizer[f]).map((f) => [f, organizer[f]])),
  },
});
