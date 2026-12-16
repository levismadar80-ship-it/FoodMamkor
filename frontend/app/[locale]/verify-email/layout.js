// @ts-check
// MEH-4519: the whole `auth` namespace for this route (ROUTE_NAMESPACES
// "verify-email" in lib/client-messages.js); the root provider ships only part of it.
import { routeMessagesLayout } from "@/components/i18n/RouteMessagesProvider";

export default routeMessagesLayout("verify-email");
