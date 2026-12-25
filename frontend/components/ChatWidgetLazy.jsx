// @ts-check
"use client";

import dynamic from "next/dynamic";
// MEH-3946: an add-on whose chunk fails to load renders nothing, not the error page.
import { optionalChunk } from "@/lib/optional-chunk";
// Locale-stripping usePathname — returns "/map" for /he/map AND /en/map
// (same import BottomNav.jsx:7 uses for its route-awareness).
import { usePathname } from "@/i18n/navigation";
// MEH-1202: isProducerDetail moved to a shared helper so BottomNav's new gate
// and this FAB gate share one owner (no keep-in-sync drift).
import { isProducerDetail } from "@/lib/producer-route";
import { useHydrated } from "@/lib/use-client-store";

// Client boundary so `ssr: false` is valid: the root layout is a Server
// Component (it exports generateMetadata), where next/dynamic ssr:false is
// disallowed. Defers the interaction-gated widget to a post-hydration chunk
// (it renders nothing until opened, so no SSR content is lost).
const ChatWidget = dynamic(optionalChunk(() => import("@/components/ChatWidget"), "ChatWidget"), {
  ssr: false,
});

// MEH-2512: form pages whose primary control sits under the mobile launcher.
// Exact path or a subpath ("/register/producer"), never a shared prefix.
// MEH-2602 put the owner dashboard here (the launcher sat over its chips at
// 375); MEH-3902 takes the site chat off the dashboard altogether, below.
// MEH-2109: the sign-in and consent screens that are not called «login» join
// it: connecting an AI app (/oauth), claiming a page, and the owner / staff
// invites. The 13/12 staging run found the launcher over «לא לאשר» on /oauth.
const FORM_ROUTES = [
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/contact",
  "/oauth",
  "/claim",
  "/owner-invite",
  "/staff-invite",
  "/freshness", // MEH-4467: it sat on the shop's facts
];

// MEH-1168 P3: the global chat FAB is suppressed on the public producer detail
// page (/producer/[id]) ONLY (MEH-3489: the widget is still mounted there, as
// businessOnly, with no FAB) — that page already carries a primary contact CTA
// + a sticky contact bar, so the FAB was a second green action that overlapped
// the contact card at 375px. The widget stays mounted everywhere else (this is
// a conditional render by route, NOT a global removal). usePathname comes from
// @/i18n/navigation, so it is locale-stripped ("/producer/123", not "/he/...").
// The dashboard subtree (/producer/dashboard/...) keeps the FAB on desktop
// (MEH-2602: hidden on phones, via FORM_ROUTES).
// MEH-1203: /favorites joins /map + /producer/[id] in the gate — the FAB
// overlapped the first card of the canonical 2-col favorites grid.
export default function ChatWidgetLazy() {
  const pathname = usePathname();
  // MEH-4300: this sits in its own Suspense boundary, which hydrates after the
  // page. A tap on a link before that moves the path first: the server drew no
  // chat for /producer/dashboard, the hydration drew one for /cart, and React
  // threw #418. Nothing is drawn until this boundary itself has hydrated.
  const hydrated = useHydrated();
  if (!hydrated) return null;
  // /map is the second page where the FAB does damage instead of good: the
  // launcher owns the bottom-END corner at z-9999 (ChatWidget.jsx:178-182,
  // insetInlineEnd — bottom-LEFT in RTL) and sits on top of the desktop
  // category-legend toggle in the same corner at z-[800] (MapPane.jsx:149,
  // absolute bottom-4 "left"-4 — a documented map-overlay physical
  // exception, rtl-ok). Every /map z-index token (rtl.md ledger: tiles 0 →
  // controls 1000) loses to the FAB's 9999, so no reshuffle inside the map
  // can win — the widget simply doesn't render on /map (all locales, mobile
  // + desktop). Industry pattern: Intercom's hide_default_launcher per-page
  // setting. Gated HERE at the lazy wrapper so /map never even downloads the
  // chat chunk; ChatWidget internals and its positioning on every other page
  // are untouched.
  if (pathname === "/map" || pathname.startsWith("/map/")) return null;
  // MEH-2835: this gate STAYS for now. Replacing it with data-chat-hide on the
  // sticky bar alone would bring back the MEH-1168 overlap: while the inline
  // ContactCard is on screen the bar is hidden, so the launcher would sit over
  // the card's CTA/channels at 375. A second mark on the inline card is needed
  // first (outside MEH-2835's file list — open for Sapir). The sticky bar
  // already carries data-chat-hide, ready for that switch.
  // MEH-3489: the business page mounts the widget WITHOUT a launcher — the
  // floating button stays off (MEH-1168); a button inside the page opens the
  // panel for that business (BusinessChatPrompt). Keyed by path, so the
  // conversation about one business never carries to another page.
  if (isProducerDetail(pathname)) return <ChatWidget key={`business:${pathname}`} businessOnly />;
  // MEH-1203: /favorites is the third page where the FAB does damage — at the
  // canonical 2-col grid the launcher's bottom-END corner (insetInlineEnd,
  // z-9999) sits over the first card. Same pathname-gate pattern as /map and
  // /producer/[id] above; the widget stays mounted everywhere else.
  if (pathname === "/favorites") return null;
  // MEH-2359: the consumer chat FAB has no job on the admin backoffice and
  // its bottom-END corner sat over the row-action column of the approvals
  // table. Same pathname gate as above.
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return null;
  // MEH-3902: the owner dashboard has its own assistant, which knows her
  // business and the screen she is on (components/owner-assistant/, in the
  // dashboard's tab row). Two assistants on one screen would answer the same
  // question two ways, so the site chat stays off the whole subtree.
  if (pathname === "/producer/dashboard" || pathname.startsWith("/producer/dashboard/")) return null;
  // MEH-2512: on phones the launcher's bottom-END corner sat over the primary
  // control of every form page (login submit, register preflight, password
  // field, contact input). No floating launcher over a form — mobile only; on
  // desktop it sits in the page corner, clear of the centred form.
  const isFormPage = FORM_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`));
  return <ChatWidget hideOnMobile={isFormPage} />;
}
