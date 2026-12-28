// @ts-check
// Adds this route's own message namespaces (ROUTE_NAMESPACES in
// lib/client-messages.js) to the root set (MEH-4088).
import { routeMessagesLayout } from "@/components/i18n/RouteMessagesProvider";

export default routeMessagesLayout("help");
