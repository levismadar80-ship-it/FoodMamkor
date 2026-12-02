// @ts-check
// MEH-3177: /settings is a client page, which cannot export metadata, so this
// server layout carries its noindex. robots.txt blocks crawling, but a blocked
// URL that is linked can still be listed without noindex.
// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

import RouteMessagesProvider from "@/components/i18n/RouteMessagesProvider";
import { routeMessages } from "@/lib/client-messages";

export const metadata = { robots: { index: false, follow: false } };

/** @param {{ children: import("react").ReactNode, params: Promise<{ locale: string }> }} props */
export default async function SettingsLayout({ children, params }) {
  // MEH-4088: this route's own message namespaces (lib/client-messages.js).
  const { locale } = await params;
  return (
    <RouteMessagesProvider pick={routeMessages("settings")} locale={locale}>
      {children}
    </RouteMessagesProvider>
  );
}
