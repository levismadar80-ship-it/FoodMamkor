// @ts-check
import { getMessages } from "next-intl/server";
import { locale as rootLocale } from "next/root-params";
import { routeMessages, routeScopedMessages } from "@/lib/client-messages";
import MergeMessagesProvider from "./MergeMessagesProvider";
import PrivateScreen from "@/components/PrivateScreen";

/**
 * MEH-2233: adds back, under one route, namespaces the root client provider
 * omits (lib/client-messages.js). Only the extra namespaces cross the wire —
 * the root set is already on the page — and the client merges the two.
 * `pick` narrows the extra set (the sign-up form needs one admin subtree).
 */
export default async function RouteMessagesProvider({ pick = routeScopedMessages, children }) {
  // MEH-4088: the locale comes from the root param (next/root-params), which
  // is part of every route's static shell.
  // DO NOT call getMessages() without a locale: next-intl then reads headers(),
  // and the route loses its prerendered HTML (review 02/12: /about and /map).
  // DO NOT await the layout's `params` for it either: on a route with its own
  // dynamic segment (producer/[id]) that suspends the layout outside its own
  // loading.js, and the site-wide blank loader shows instead
  // (nav-throttled.spec.ts, 02/12).
  const messages = await getMessages({ locale: await rootLocale() });
  return <MergeMessagesProvider messages={pick(messages)}>{children}</MergeMessagesProvider>;
}

// MEH-4467: pages that show the visitor's own details, so the session recorder
// must not read them (PrivateScreen.jsx). The dashboard, the admin and the
// settings wrap themselves in their own layouts.
export const PERSONAL_ROUTES = new Set(["my-orders", "messages", "order/[id]", "registration/[token]"]);

/**
 * MEH-4088: a route folder's layout, which adds that route's own namespaces
 * (ROUTE_NAMESPACES in lib/client-messages.js). Use it as the whole layout:
 * `export default routeMessagesLayout("map");`
 * @param {string} route  the folder under app/[locale], e.g. "producer/[id]"
 */
export function routeMessagesLayout(route) {
  const personal = PERSONAL_ROUTES.has(route);
  const pick = routeMessages(route);
  /** @param {{ children: import("react").ReactNode }} props */
  return function RouteMessagesLayout({ children }) {
    return (
      <RouteMessagesProvider pick={pick}>
        {personal ? <PrivateScreen>{children}</PrivateScreen> : children}
      </RouteMessagesProvider>
    );
  };
}
