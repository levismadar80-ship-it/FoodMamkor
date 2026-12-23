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

// Saved together, and the server copies a zone's terms onto its cities, so the
// whole group moves forward from the answer (BUSINESS_LINKED on the server).
const DELIVERY = [
  "offers_delivery",
  "delivery_nationwide",
  "delivery_area_cities",
  "delivery_areas",
  "delivery_zones",
  "delivery_excluded_cities",
];

/** @param {any} value */
const isRow = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** The stored rows with only the keys the form sends; ids and the like go.
 * @param {any} stored @param {any} sent */
function asSent(stored, sent) {
  if (!Array.isArray(stored) || !Array.isArray(sent) || !isRow(sent[0])) return stored;
  const keys = new Set(sent.flatMap((row) => Object.keys(row)));
  return stored.map((row) =>
    isRow(row) ? Object.fromEntries(Object.entries(row).filter(([key]) => keys.has(key))) : row,
  );
}

/** Blank, null, false and [] are one «nothing», as on the server, and the
 * order of an object's keys means nothing.
 * @param {any} value */
function comparable(value) {
  if (value == null || value === "" || value === false) return "";
  if (Array.isArray(value) && value.length === 0) return "";
  if (typeof value === "string") return value.trim();
  return JSON.stringify(value, (_key, v) =>
    isRow(v)
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([, inner]) => inner !== null && inner !== "" && inner !== false)
            .sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : v,
  );
}

/** The record's new values once this form's `key` was saved.
 * @param {string} key @param {any} value @param {Record<string, any>} stored */
function movedOn(key, value, stored) {
  if (key === "category_ids") return { categories: value.map((/** @type {any} */ id) => ({ id })) };
  const keys = DELIVERY.includes(key) ? DELIVERY : [key];
  const answered = keys.filter((one) => stored[one] !== undefined);
  return { [key]: value, ...Object.fromEntries(answered.map((one) => [one, stored[one]])) };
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
      const next = { ...before };
      for (const [key, value] of Object.entries(payload)) {
        if (comparable(value) === comparable(asSent(seen[key], value))) continue;
        Object.assign(next, movedOn(key, value, response?.data ?? {}));
      }
      ref.current = next;
    },
  }));
  return api;
}
