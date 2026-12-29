// @ts-check
"use client";
/**
 * Module:   manual-free-lines
 * Purpose:  The lines that are not on the menu («פריט שלא בתפריט») which the
 *           owner adds to an order she took by phone or WhatsApp (MEH-4518):
 *           one store read by the order bar's count (use-order-cart), the
 *           sheet that lists and sends them, and the form on /orders/new.
 * Touches:  nothing outside memory: the lines live until the order is sent,
 *           or the tab is closed. Never in localStorage.
 * Does NOT: price anything (the owner types the price; the server checks the
 *           bounds and the total cap) or exist outside the manual order page
 *           (a buyer's cart never reads it).
 * Related:  backend/app/schemas/product_order_owner_add.py (FreeLineIn: the
 *           same bounds), components/dashboard/orders/FreeLines.jsx
 * History:  MEH-4518 (creation, stage B)
 */

import { useSyncExternalStore } from "react";

import serverConstants from "@/lib/server-constants.json";
import { shekelsToAgorot } from "@/lib/money";
import { onSignOut } from "@/lib/sign-out-cleanup";

export const FREE_NAME_MAX = serverConstants.order_free_name_max;
export const FREE_QTY_MAX = serverConstants.order_max_qty_per_item;
const FREE_NAME_MIN = serverConstants.order_free_name_min;
const PRICE_MAX_AGOROT = serverConstants.order_free_price_max_agorot;
/** A letter in any script, as backend/app/schemas/identity_check.py counts it. */
const LETTER = /[\p{Lu}\p{Ll}\p{Lt}\p{Lo}]/gu;

/** @typedef {{ id: string, name: string, qty: number, priceAgorot: number }} FreeLine */

/** @type {FreeLine[]} */
let lines = [];
/** @type {Set<() => void>} */
const listeners = new Set();
/** @type {FreeLine[]} */
const NONE = [];
let nextId = 1;

function notifyFreeLines() {
  listeners.forEach((listener) => listener());
}

/** @param {() => void} listener */
function subscribeFreeLines(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** @returns {FreeLine[]} the lines, the same array until a change */
export function useFreeLines() {
  return useSyncExternalStore(subscribeFreeLines, () => lines, () => NONE);
}

/**
 * The name, quantity and price as typed, checked as the server checks them.
 * @param {{ name: string, qty: string | number, price: string }} typed
 * @returns {{ line: Omit<FreeLine, "id"> } | { error: "name" | "qty" | "price" }}
 */
export function readFreeLine({ name, qty, price }) {
  const clean = name.split(/\s+/).filter(Boolean).join(" ");
  if ((clean.match(LETTER) ?? []).length < FREE_NAME_MIN || clean.length > FREE_NAME_MAX) return { error: "name" };
  const count = Number(qty);
  if (!Number.isInteger(count) || count < 1 || count > FREE_QTY_MAX) return { error: "qty" };
  const shekels = Number(String(price).trim() || "0");
  const agorot = Number.isFinite(shekels) ? shekelsToAgorot(shekels) : NaN;
  if (!(agorot >= 0 && agorot <= PRICE_MAX_AGOROT)) return { error: "price" };
  return { line: { name: clean, qty: count, priceAgorot: agorot } };
}

/** @param {Omit<FreeLine, "id">} line */
export function addFreeLine(line) {
  lines = [...lines, { ...line, id: `free-${nextId++}` }];
  notifyFreeLines();
}

/** @param {string} id */
export function removeFreeLine(id) {
  lines = lines.filter((line) => line.id !== id);
  notifyFreeLines();
}

/** After the order is sent, and on sign-out: the next order starts with none. */
export function clearFreeLines() {
  if (lines.length === 0) return;
  lines = [];
  notifyFreeLines();
}
onSignOut(clearFreeLines);

/** @param {FreeLine[]} list */
export function freeCount(list) {
  return list.reduce((sum, line) => sum + line.qty, 0);
}

/** @param {FreeLine[]} list */
export function freeTotalAgorot(list) {
  return list.reduce((sum, line) => sum + line.qty * line.priceAgorot, 0);
}

/**
 * The body's `free_items`, or nothing when there are none (a buyer's body
 * never carries the field: the buyer's routes refuse it).
 * @param {FreeLine[] | undefined} list
 */
export function freeItemsBody(list) {
  if (!list || list.length === 0) return {};
  return { free_items: list.map((line) => ({ name: line.name, qty: line.qty, unit_price_agorot: line.priceAgorot })) };
}
