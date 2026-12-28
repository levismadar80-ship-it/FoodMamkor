// @ts-check
// MEH-4088: adds this route's own message namespaces (ROUTE_NAMESPACES in
// lib/client-messages.js) to the root set, for its page, loading and not-found.
import { routeMessagesLayout } from "@/components/i18n/RouteMessagesProvider";

export default routeMessagesLayout("about/for-businesses/guides/product-photography");
