// @ts-check
import { locale as rootLocale } from "next/root-params";

import EventsClient from "../events/EventsClient";
import { emptyPageBusinesses } from "@/lib/empty-page-businesses-ssr";
import { FEW_ROWS } from "@/lib/empty-page-businesses";
import { serverFetch } from "@/lib/server-fetch";
import { API_URL } from "@/lib/env";
import HubFaq from "@/components/HubFaq";
import { WHATS_ON_FAQ } from "@/lib/whats-on-faq";
import RouteMessagesProvider from "@/components/i18n/RouteMessagesProvider";
import { routeMessages } from "@/lib/client-messages";
import { OFFER_CITY_GATE_SCRIPT } from "@/lib/offer-city-gate-inline";

/**
 * Module:   (whats-on)/layout
 * Purpose:  MEH-3463 — /events and /experiences are two URLs of ONE screen.
 *           This layout renders that screen once (EventsClient: hero, tab row,
 *           filters, list) and keeps it mounted while the URL moves between
 *           the two pages, so a tab switch is a plain Next navigation with no
 *           whole-page loader and no remount.
 * Does NOT: decide the tab. EventsClient reads it from the URL (usePathname);
 *           the two pages only carry the route and its metadata.
 * Related:  app/[locale]/events/EventsClient.jsx, e2e/flows/46-hub-tab-switch.spec.ts.
 * History:  MEH-3463 (creation). Replaces MEH-2980's in-place history.pushState,
 *           which showed one URL with the other page's tree and left the screen
 *           half events, half experiences on a phone (20/11).
 */
export default async function WhatsOnLayout({ children }) {
  // The root param, not the params prop: awaiting it would suspend the layout (RouteMessagesScope).
  const locale = await rootLocale();
  // MEH-2233: both lists are read here, on the server, so the first HTML
  // already holds the rows. Before, the list waited for the JS bundle and a
  // client request: the LCP (a row's text) landed at ~6.3s on a phone
  // (staging 20/11, slow 4G + CPU x4). The layout does not know the tab, so it
  // reads both; each is cached for 60s (ISR), like the home page's feed.
  const [events, experiences] = await Promise.all([firstList("/events"), firstList("/experiences")]);
  // Few or no rows on either tab → the shops the page then offers (EventsClient).
  const few = [events, experiences].some((rows) => rows && rows.length <= FEW_ROWS);
  const businesses = few ? await emptyPageBusinesses("visit") : null;
  // MEH-4088: the hub's own message namespaces (lib/client-messages.js),
  // around EventsClient too, which the layout renders outside the pages.
  return (
    <RouteMessagesProvider pick={routeMessages("(whats-on)")}>
      {/* MEH-4338: the page goes FIRST. Its only output is the top marker
          (HubTop), and Next scrolls a navigation to the first DOM node of the
          page segment that changed. Below the hub, or with no node at all, a
          visitor arriving from a scrolled home page kept that offset and landed
          on the footer. Tab switches stay put: HubShell pushes scroll:false. */}
      {children}
      <script dangerouslySetInnerHTML={{ __html: OFFER_CITY_GATE_SCRIPT }} />
      {/* Both tabs' questions are built here, on the server; EventsClient shows
          the open tab's, under the list, so the page holds one #faq. */}
      <EventsClient
        initialRows={{ events, experiences }}
        initialBusinesses={businesses}
        faq={{
          events: <HubFaq faq={WHATS_ON_FAQ.events} locale={locale} />,
          experiences: <HubFaq faq={WHATS_ON_FAQ.experiences} locale={locale} />,
        }}
      />
    </RouteMessagesProvider>
  );
}

const FIRST_PAINT_TIMEOUT_MS = 2500;

/**
 * The unfiltered list, or null on any failure — null tells EventsClient to
 * fetch it itself, exactly as before (a backend blip never becomes an error
 * page or an empty list).
 * @param {string} path
 */
async function firstList(path) {
  try {
    // One short attempt: the HTML waits on it, and a miss only means the client
    // fetches (serverFetch's defaults, 8s × 3, could hold a cold page ~25s).
    const res = await serverFetch(`${API_URL}${path}`, { next: { revalidate: 60 } }, { timeoutMs: FIRST_PAINT_TIMEOUT_MS, retries: 0 });
    if (!res.ok) return null;
    const json = await res.json();
    // Every row an object with an id: a malformed row must not break the server render.
    return Array.isArray(json) && json.every((x) => !!x && typeof x === "object" && "id" in x) ? json : null;
  } catch {
    // serverFetch reported a failed read; a malformed body must not break the server render, the browser reads it after load
    return null;
  }
}
