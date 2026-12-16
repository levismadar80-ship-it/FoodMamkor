// @ts-check
// Adds this route's message namespace (ROUTE_NAMESPACES in
// lib/client-messages.js) to the root set. REUSES: unsubscribe/weekly/layout.js.
import { routeMessagesLayout } from "@/components/i18n/RouteMessagesProvider";

export default routeMessagesLayout("unsubscribe/owner");
