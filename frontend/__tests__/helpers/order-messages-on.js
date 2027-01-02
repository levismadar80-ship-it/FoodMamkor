/**
 * MEH-4467 — the order messages that are still switched off
 * (lib/server-constants.json `order_*_live`): turns them on for the tests of
 * one `describe`, so both sides of each screen are checked.
 */
import { afterEach, beforeEach } from "vitest";
import SHARED from "@/lib/server-constants.json";

const KEYS = ["order_updates_live", "order_shipped_live", "order_review_whatsapp_live"];

export function orderMessagesOn() {
  beforeEach(() => KEYS.forEach((key) => { SHARED[key] = true; }));
  afterEach(() => KEYS.forEach((key) => { SHARED[key] = false; }));
}
