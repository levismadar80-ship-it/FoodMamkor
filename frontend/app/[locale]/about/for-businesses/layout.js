// @ts-check
// MEH-4519: the whole `join` namespace for this route (ROUTE_NAMESPACES
// "about/for-businesses" in lib/client-messages.js); the root provider ships only part of it.
import { routeMessagesLayout } from "@/components/i18n/RouteMessagesProvider";

export default routeMessagesLayout("about/for-businesses");
