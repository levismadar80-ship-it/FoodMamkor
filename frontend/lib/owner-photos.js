// @ts-check
/**
 * Module:   owner-photos
 * Purpose:  The owner attaches product photos in her dashboard assistant
 *           (MEH-4013): send each one to POST /chat/owner/product-photo, and
 *           turn the answers into the chat's reply (which line, which rows,
 *           whether to open the menu upload instead).
 * Touches:  POST /chat/owner/product-photo (stores the photo in her own upload
 *           folder and suggests a name; nothing else is saved).
 * Does NOT: create a product (OwnerAssistantPhotoCard posts to
 *           /producers/me/products after she taps «הוספה»).
 * Related:  backend/app/routers/chat_owner_photo.py · lib/menu-image.js
 * History:  MEH-4013 (creation).
 */

import api from "@/lib/api";
import { shrinkMenuImage } from "@/lib/menu-image";
import { OwnerProductPhotoChatOwnerProductPhotoPostResponse as PhotoOut } from "@/lib/generated/api.zod";

export const MAX_PHOTOS = 5;

/**
 * @typedef {{ image_url: string, status: "ok" | "failed" | "offline" | "limit",
 *   kind?: "product" | "menu" | "other" | null, name?: string | null, description?: string | null }} PhotoAnswer
 * A row of the card, kept in the chat message so a closed and reopened
 * panel shows what she typed (review, MEH-4013).
 * @typedef {{ key: string, image_url: string, name: string, description: string,
 *   price_min: string, price_max: string, price_unit: string, uncertain: string[] }} PhotoRow
 */

/**
 * One request per photo, in order, so the per-IP upload limit and the daily
 * counts are spent one at a time. A photo that fails is null. `stopped()`
 * true (she started «שיחה חדשה») ends the loop before the next photo.
 * @param {File[]} files
 * @param {"he" | "en"} locale
 * @param {() => boolean} [stopped]
 * @returns {Promise<(PhotoAnswer | null)[]>}
 */
export async function sendOwnerPhotos(files, locale, stopped = () => false) {
  /** @type {(PhotoAnswer | null)[]} */
  const out = [];
  for (const file of files.slice(0, MAX_PHOTOS)) {
    if (stopped()) break;
    try {
      const fd = new FormData();
      fd.append("file", await shrinkMenuImage(file), file.name || "photo.jpg");
      fd.append("locale", locale);
      const res = await api.post("/chat/owner/product-photo", fd);
      // Rule 19: parse before use; a shape we don't know is a failed photo.
      const parsed = PhotoOut.safeParse(res.data);
      out.push(parsed.success ? parsed.data : null);
    } catch {
      out.push(null);
    }
  }
  return out;
}

/** Which line explains the rows: the first reason a name may be missing. */
const LINE_ORDER = /** @type {const} */ (["offline", "limit", "failed"]);

/**
 * @param {(PhotoAnswer | null)[]} answers
 * @returns {{ line: string, count: number, rows: PhotoRow[], action?: "add_products",
 *   notUploaded: number, menuToo: boolean }}
 *   `line` is an `owner_assistant.photo.*` key; `count` feeds its plural.
 *   `notUploaded` photos failed beside ones that worked, and `menuToo` is a
 *   menu photo beside product photos: each adds its own sentence, so no photo
 *   is dropped without a word (review, MEH-4013).
 */
export function photoReply(answers) {
  const stored = answers.filter((a) => a !== null);
  const notUploaded = answers.length - stored.length;
  const menus = stored.filter((a) => a.status === "ok" && a.kind === "menu");
  const products = stored.filter((a) => !(a.status === "ok" && a.kind === "menu"));
  if (products.length === 0) {
    if (menus.length > 0) return { line: "menu", count: menus.length, rows: [], action: "add_products", notUploaded, menuToo: false };
    return { line: "upload_failed", count: answers.length, rows: [], notUploaded: 0, menuToo: false };
  }
  const rows = products.map((a, i) => ({
    key: `p${i}`,
    image_url: a.image_url,
    name: a.name ?? "",
    description: a.description ?? "",
    price_min: "",
    price_max: "",
    price_unit: "unit",
    uncertain: [],
  }));
  const unnamed = products.filter((a) => !a.name);
  const reason = LINE_ORDER.find((s) => unnamed.some((a) => a.status === s));
  // "ok" without a name: the model saw no product ("other"). Same line as a
  // failed read: the photo is kept, she names it.
  const line = unnamed.length === 0 ? "ready" : reason ?? "failed";
  return { line, count: rows.length, rows, notUploaded, menuToo: menus.length > 0 };
}
