/**
 * whatsappKindName: the name an admin reads for a stored WhatsApp `kind`.
 *
 * The backend stores "text" or "template[product_order_new_v1]"
 * (backend/app/services/whatsapp.py). The version (_v1, _v2) says nothing to
 * the reader, so all versions of one message share a name in
 * admin.whatsapp_failures.kinds. An unknown one reads «הודעה אחרת».
 *
 * @param {any} t translator of the "admin" namespace
 * @param {string} kind
 * @returns {string}
 */
export function whatsappKindName(t, kind) {
  const base = String(kind || "").replace(/^template\[(.*)\]$/, "$1").replace(/_v\d+$/, "");
  const key = `whatsapp_failures.kinds.${base}`;
  return t(/^[a-z0-9_]+$/.test(base) && t.has(key) ? key : "whatsapp_failures.kinds.other");
}
