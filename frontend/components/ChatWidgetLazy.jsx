// @ts-check
"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
// MEH-3946: an add-on whose chunk fails to load renders nothing, not the error page.
import { optionalChunk } from "@/lib/optional-chunk";
// Locale-stripping usePathname — returns "/map" for /he/map AND /en/map
// (same import BottomNav.jsx:7 uses for its route-awareness).
import { usePathname } from "@/i18n/navigation";
// MEH-1202: isProducerDetail moved to a shared helper so BottomNav's new gate
// and this FAB gate share one owner (no keep-in-sync drift).
import { isAdminRoute, isOwnerDashboardRoute } from "@/lib/bottom-nav-routes";
import { isProducerDetail } from "@/lib/producer-route";
import { useChatRequested } from "@/lib/business-chat";
import { useHydrated, useMediaQuery } from "@/lib/use-client-store";

// Client boundary so `ssr: false` is valid: the root layout is a Server
// Component (it exports generateMetadata), where next/dynamic ssr:false is
// disallowed. Defers the interaction-gated widget to a post-hydration chunk
// (it renders nothing until opened, so no SSR content is lost).
const ChatWidget = dynamic(optionalChunk(() => import("@/components/ChatWidget"), "ChatWidget"), {
  ssr: false,
});

// MEH-4821: from here down «FAB» is the corner button from 768px up; a phone
// has none, and opens the panel from the button beside the search.
// MEH-1168 P3: the global chat FAB is suppressed on the public producer detail
// page (/producer/[id]) ONLY (MEH-3489: the widget is still mounted there, as
// with no FAB) — that page already carries a primary contact CTA
// + a sticky contact bar, so the FAB was a second green action that overlapped
// the contact card at 375px. The widget stays mounted everywhere else (this is
// a conditional render by route, NOT a global removal). usePathname comes from
// @/i18n/navigation, so it is locale-stripped ("/producer/123", not "/he/...").
// MEH-1203: /favorites joins /map + /producer/[id] in the gate — the FAB
// overlapped the first card of the canonical 2-col favorites grid.
/** The pages with no corner button; the comments beside each return say why. @param {string} pathname */
const hasNoLauncher = (pathname) =>
  isMap(pathname) || isProducerDetail(pathname) || pathname === "/favorites" || hasNoChat(pathname);
/** @param {string} pathname */
const isMap = (pathname) => pathname === "/map" || pathname.startsWith("/map/");
/** @param {string} pathname */
const hasNoChat = (pathname) => isAdminRoute(pathname) || isOwnerDashboardRoute(pathname);

export default function ChatWidgetLazy() {
  const pathname = usePathname();
  // MEH-4300: this sits in its own Suspense boundary, which hydrates after the
  // page. A tap on a link before that moves the path first: the server drew no
  // chat for /producer/dashboard, the hydration drew one for /cart, and React
  // threw #418. Nothing is drawn until this boundary itself has hydrated.
  const hydrated = useHydrated();
  // MEH-4821: with no floating button to draw (a phone, and the pages below at
  // every width) the chat's code waits for the first request. Mounted with the
  // page it held up the rest of the page: on /map the row that answers a tap on
  // «קרוב אליי» came 670 ms after the finger instead of 430, a visible jump.
  // Once it is here it stays, so a conversation survives a turned tablet.
  const requested = useChatRequested();
  const wide = useMediaQuery("(min-width: 768px)");
  const [here, setHere] = useState(false);
  const needed = requested || (wide === true && !hasNoLauncher(pathname));
  if (needed && !here) setHere(true);
  if (!hydrated) return null;
  if (!here) return null;
  // /map is the second page where the FAB does damage instead of good: the
  // launcher owns the bottom-END corner at z-9999 (ChatWidget.jsx:178-182,
  // insetInlineEnd — bottom-LEFT in RTL) and sits on top of the desktop
  // category-legend toggle in the same corner at z-[800] (MapPane.jsx:149,
  // absolute bottom-4 "left"-4 — a documented map-overlay physical
  // exception, rtl-ok). Every /map z-index token (rtl.md ledger: tiles 0 →
  // controls 1000) loses to the FAB's 9999, so no reshuffle inside the map
  // can win — the widget simply doesn't render on /map (all locales, mobile
  // + desktop). Industry pattern: Intercom's hide_default_launcher per-page
  // setting. MEH-4821: the panel itself is mounted, without the floating
  // button, because the header's assistant button works here on a phone.
  if (isMap(pathname)) return <ChatWidget launcher={false} />;
  // MEH-3489: the business page mounts the widget WITHOUT a launcher — the
  // floating button stays off (MEH-1168); a button inside the page opens the
  // panel for that business (BusinessChatPrompt). Keyed by path, so the
  // conversation about one business never carries to another page.
  if (isProducerDetail(pathname)) return <ChatWidget key={`business:${pathname}`} launcher={false} />;
  // MEH-1203: /favorites is the third page where the FAB does damage — at the
  // canonical 2-col grid the launcher's bottom-END corner (insetInlineEnd,
  // z-9999) sits over the first card. Same pathname-gate pattern as /map and
  // /producer/[id] above; the widget stays mounted everywhere else.
  if (pathname === "/favorites") return <ChatWidget launcher={false} />;
  // MEH-2359: the consumer chat FAB has no job on the admin backoffice and
  // its bottom-END corner sat over the row-action column of the approvals
  // table. Same pathname gate as above.
  if (isAdminRoute(pathname)) return null;
  // MEH-3902: the owner dashboard has its own assistant, which knows her
  // business and the screen she is on (components/owner-assistant/, in the
  // dashboard's tab row). Two assistants on one screen would answer the same
  // question two ways, so the site chat stays off the whole subtree.
  if (isOwnerDashboardRoute(pathname)) return null;
  return <ChatWidget />;
}
