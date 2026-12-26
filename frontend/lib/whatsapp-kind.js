// @ts-check
/**
 * whatsappKindName: the name an admin reads for a stored WhatsApp `kind`.
 *
 * The backend stores "text" or "template[product_order_new_v1]"
 * (backend/app/services/whatsapp.py). The version (_v1, _v2) says nothing to
 * the reader, so all versions of one message share a name, and so does its text
 * for a nationwide parcel (_parcel). A message the email
 * log also names (same event, same reader) takes that name; the rest are in
 * admin.whatsapp_failures.kinds. An unknown one reads «הודעה אחרת».
 */
import SAME_AS_EMAIL from "@/lib/whatsapp-kind-emails.json";

const EMAIL_KIND = new Map(Object.entries(SAME_AS_EMAIL));

/**
 * @param {any} tAdmin translator of the "admin" namespace
 * @param {string} kind
 * @returns {string}
 */
export function whatsappKindName(tAdmin, kind) {
  const base = String(kind || "").replace(/^template\[(.*)\]$/, "$1").replace(/(_parcel)?_v\d+$/, "");
  if (!/^[a-z0-9_]+$/.test(base)) return tAdmin("whatsapp_failures.kinds.other");
  const email = EMAIL_KIND.get(base);
  const key = email ? `emails.kinds.${email}` : `whatsapp_failures.kinds.${base}`;
  return tAdmin(tAdmin.has(key) ? key : "whatsapp_failures.kinds.other");
}
