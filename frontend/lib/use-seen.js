// @ts-check
"use client";
/**
 * Module:   use-seen
 * Purpose:  What a form was opened with, sent beside its save as `seen`, so
 *           the server can tell a field this person changed from one that only
 *           travelled along. A field somebody else changed meanwhile is then
 *           kept; the same field changed by both is refused (409
 *           `edit_conflict`), never silently overwritten.
 * Does NOT: compare or merge: backend/app/services/edit_conflict.py does.
 * Related:  backend/app/schemas/seen.py (the routes that read `seen`).
 * History:  MEH-3625.
 */
import { useRef, useState } from "react";

/**
 * `payload` with the opening value of each of its fields that `record` has.
 * `record` is the row as the API sent it, not the form's own copy.
 * @param {Record<string, any>} payload
 * @param {Record<string, any> | null | undefined} record
 */
export function withSeen(payload, record) {
  if (!record) return payload;
  /** @type {Record<string, any>} */
  const seen = {};
  for (const key of Object.keys(payload)) {
    // Read as rows, written as a flat list of ids or cities.
    if (key === "category_ids" && Array.isArray(record.categories)) {
      seen[key] = record.categories.map((/** @type {any} */ c) => c.id);
    } else if (key === "delivery_area_cities" && Array.isArray(record.delivery_areas)) {
      seen[key] = record.delivery_areas.map((/** @type {any} */ a) => a.city);
    } else if (record[key] !== undefined) {
      seen[key] = record[key];
    }
  }
  return Object.keys(seen).length ? { ...payload, seen } : payload;
}

/** Blank, null, false and [] are one «nothing», as on the server.
 * @param {any} value */
function comparable(value) {
  if (value == null || value === "" || value === false) return "";
  if (Array.isArray(value) && value.length === 0) return "";
  return typeof value === "string" ? value.trim() : JSON.stringify(value);
}

/**
 * For a form that stays open after a save.
 * `saved` moves the opening values forward only for the fields this form
 * changed: a field left alone may hold somebody else's newer value on the
 * server, and the form still shows the old one, so the next save has to say so.
 * @param {Record<string, any> | null | undefined} record
 */
export function useSeen(record) {
  const ref = useRef(record);
  const [api] = useState(() => ({
    /** @param {Record<string, any> | null | undefined} next */
    open: (next) => {
      ref.current = next;
    },
    /** @param {Record<string, any>} payload */
    add: (payload) => withSeen(payload, ref.current),
    /** @param {Record<string, any>} payload @param {any} [response] the axios response */
    saved: (payload, response) => {
      const before = ref.current;
      if (!before) return;
      const { seen = {} } = withSeen(payload, before);
      const stored = response?.data;
      const next = { ...before };
      for (const [key, value] of Object.entries(payload)) {
        if (comparable(value) === comparable(seen[key])) continue;
        if (key === "category_ids") next.categories = value.map((/** @type {any} */ id) => ({ id }));
        else next[key] = stored?.[key] !== undefined ? stored[key] : value;
      }
      ref.current = next;
    },
  }));
  return api;
}
