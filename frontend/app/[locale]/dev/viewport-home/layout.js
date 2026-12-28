// @ts-check
// MEH-4347: this route renders the home page, so it carries the home page's
// message namespaces (ROUTE_NAMESPACES in lib/client-messages.js).
import { routeMessagesLayout } from "@/components/i18n/RouteMessagesProvider";

export default routeMessagesLayout("dev/viewport-home");
