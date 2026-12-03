// @ts-check
// MEH-4088: the recipe page's own message namespaces (ROUTE_NAMESPACES in
// lib/client-messages.js) — it no longer inherits the business page's set.
import { routeMessagesLayout } from "@/components/i18n/RouteMessagesProvider";

export default routeMessagesLayout("[slug]/recipes/[recipe_id]");
