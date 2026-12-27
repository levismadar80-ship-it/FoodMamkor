// @ts-check
/**
 * Module:   shop-facts-server
 * Purpose:  The shop behind a monthly freshness link: its public facts and its
 *           page address, read and worded on the server with the whole catalog,
 *           so /freshness/confirm ships none of it. The `server-only` line
 *           makes a client import fail the build.
 * Does NOT: verify the link; the confirm itself does.
 * Related:  lib/business-twin-facts.js · app/[locale]/freshness/confirm/page.js ·
 *           __tests__/RouteMessagesScope.test.jsx (stops its walk at such a file).
 * History:  MEH-4467 (creation, 25/12/2026).
 */
import "server-only";
import { factsToConfirm } from "@/lib/business-twin-facts";
import { producerPath } from "@/lib/producer-path";
import { ProducerDetailSchema } from "@/lib/schemas";
import { fetchSsrEntity } from "@/lib/ssr-entity-fetch";
import { knownLocale } from "@/i18n/languages";

/** Null when the shop is not public, has nothing to show, or the read failed:
 * the question then stands alone, as before.
 * @param {string} id @param {string} locale
 * @returns {Promise<{ facts: ReturnType<typeof factsToConfirm>, href: string } | null>} */
export async function readShopFacts(id, locale) {
  let shop = null;
  try {
    shop = await fetchSsrEntity({ path: "/producers", id, route: "/freshness/confirm", noun: "producer", schema: ProducerDetailSchema, fresh: true });
  } catch {
    return null; // reported by fetchSsrEntity
  }
  const href = shop && producerPath(shop);
  if (!href) return null;
  const facts = factsToConfirm(shop, knownLocale(locale), new Date());
  return facts.length > 0 ? { facts, href } : null;
}
