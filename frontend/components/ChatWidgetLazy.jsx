// @ts-check
"use client";

import dynamic from "next/dynamic";
// MEH-3946: an add-on whose chunk fails to load renders nothing, not the error page.
import { optionalChunk } from "@/lib/optional-chunk";
// Locale-stripping usePathname — returns "/map" for /he/map AND /en/map
// (same import BottomNav.jsx:7 uses for its route-awareness).
import { usePathname } from "@/i18n/navigation";
import { isAdminRoute, isOwnerDashboardRoute } from "@/lib/bottom-nav-routes";
import { isProducerDetail } from "@/lib/producer-route";
import { useChatRequested } from "@/lib/business-chat";
import { useHydrated } from "@/lib/use-client-store";

// Client boundary so `ssr: false` is valid: the root layout is a Server
// Component (it exports generateMetadata), where next/dynamic ssr:false is
// disallowed. Defers the interaction-gated widget to a post-hydration chunk
// (it renders nothing until opened, so no SSR content is lost).
const ChatWidget = dynamic(optionalChunk(() => import("@/components/ChatWidget"), "ChatWidget"), {
  ssr: false,
});

export default function ChatWidgetLazy() {
  const pathname = usePathname();
  // MEH-4300: this sits in its own Suspense boundary, which hydrates after the
  // page. A tap on a link before that moves the path first: the server drew no
  // chat for /producer/dashboard, the hydration drew one for /cart, and React
  // threw #418. Nothing is drawn until this boundary itself has hydrated.
  const hydrated = useHydrated();
  // MEH-4821: the chat's code waits for the first request, on every page.
  // Mounted with the page it held up the rest of it: on /map the row that
  // answers a tap on «קרוב אליי» came 670 ms after the finger instead of 430, a
  // visible jump. Once asked for it stays, so a conversation is not lost.
  const requested = useChatRequested();
  if (!hydrated || !requested) return null;
  // MEH-2359: the shopper's chat has no job on the admin backoffice.
  if (isAdminRoute(pathname)) return null;
  // MEH-3902: the owner dashboard has its own assistant, which knows her
  // business and the screen she is on (components/owner-assistant/, in the
  // dashboard's tab row). Two assistants on one screen would answer the same
  // question two ways, so the site chat stays off the whole subtree.
  if (isOwnerDashboardRoute(pathname)) return null;
  // MEH-3489: keyed by path on a business page, so the conversation about one
  // business never carries to another page.
  return <ChatWidget key={isProducerDetail(pathname) ? `business:${pathname}` : "site"} />;
}
