// @ts-check
/**
 * Module:   pickup-note-link
 * Purpose:  The «הוראות איסוף» text of a pickup point without its WhatsApp
 *           invite, which the point shows as its own link instead
 *           (PickupGroupLink).
 * Does NOT: find the invite. The API does (backend/app/schemas/catalog.py
 *           pickup_group_url) and sends it as `location.pickup_group_url`, also
 *           for an approximate point whose note it withholds. Not the
 *           business-wide group (`producer.whatsapp_group`, WhatsAppUpdatesPill).
 * History:  MEH-4195 (creation).
 */

const SEPARATORS = new Set([":", "·", ",", "-"]);

/**
 * @param {string | null | undefined} note
 * @param {string | null | undefined} groupUrl
 * @returns {string}
 */
export function pickupNoteText(note, groupUrl) {
  const raw = (note || "").trim();
  if (!groupUrl || !raw.includes(groupUrl)) return raw;
  // Drop the «:», «·», «,» or «-» that introduced the invite.
  const words = raw.replace(groupUrl, " ").split(/\s/).filter(Boolean);
  while (words.length > 0 && SEPARATORS.has(words[0])) words.shift();
  let text = words.join(" ");
  while (text && SEPARATORS.has(text.at(-1) ?? "")) text = text.slice(0, -1).trimEnd();
  return text;
}
