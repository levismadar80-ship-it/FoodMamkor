// @ts-check
import { getMessages } from "next-intl/server";
import { routeMessages, routeScopedMessages } from "@/lib/client-messages";
import MergeMessagesProvider from "./MergeMessagesProvider";

/**
 * MEH-2233: adds back, under one route, namespaces the root client provider
 * omits (lib/client-messages.js). Only the extra namespaces cross the wire —
 * the root set is already on the page — and the client merges the two.
 * `pick` narrows the extra set (the sign-up form needs one admin subtree).
 */
export default async function RouteMessagesProvider({ pick = routeScopedMessages, children }) {
  const messages = await getMessages();
  return <MergeMessagesProvider messages={pick(messages)}>{children}</MergeMessagesProvider>;
}

/**
 * MEH-4088: a route folder's layout, which adds that route's own namespaces
 * (ROUTE_NAMESPACES in lib/client-messages.js). Use it as the whole layout:
 * `export default routeMessagesLayout("map");`
 * @param {string} route  the folder under app/[locale], e.g. "producer/[id]"
 */
export function routeMessagesLayout(route) {
  const pick = routeMessages(route);
  /** @param {{ children: import("react").ReactNode }} props */
  return function RouteMessagesLayout({ children }) {
    return <RouteMessagesProvider pick={pick}>{children}</RouteMessagesProvider>;
  };
}
