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
 * @typedef {{ key: string, image_url: string, name: string, description: string }} PhotoRow
 */

/**
 * One request per photo, in order, so the shared per-IP upload limit and the
 * daily suggestion count are spent one at a time. A photo that fails is null.
 * @param {File[]} files
 * @param {"he" | "en"} locale
 * @returns {Promise<(PhotoAnswer | null)[]>}
 */
export async function sendOwnerPhotos(files, locale) {
  /** @type {(PhotoAnswer | null)[]} */
  const out = [];
  for (const file of files.slice(0, MAX_PHOTOS)) {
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
 * @returns {{ line: string, count: number, rows: PhotoRow[], action?: "add_products" }}
 *   `line` is an `owner_assistant.photo.*` key; `count` feeds its plural.
 */
export function photoReply(answers) {
  const stored = answers.filter((a) => a !== null);
  const menus = stored.filter((a) => a.status === "ok" && a.kind === "menu");
  const products = stored.filter((a) => !(a.status === "ok" && a.kind === "menu"));
  if (products.length === 0) {
    if (menus.length > 0) return { line: "menu", count: menus.length, rows: [], action: "add_products" };
    return { line: "upload_failed", count: answers.length, rows: [] };
  }
  const rows = products.map((a, i) => ({
    key: `p${i}`,
    image_url: a.image_url,
    name: a.name ?? "",
    description: a.description ?? "",
  }));
  const unnamed = products.filter((a) => !a.name);
  const reason = LINE_ORDER.find((s) => unnamed.some((a) => a.status === s));
  // "ok" without a name: the model saw no product ("other"). Same line as a
  // failed read: the photo is kept, she names it.
  const line = unnamed.length === 0 ? "ready" : reason ?? "failed";
  return { line, count: rows.length, rows };
}
