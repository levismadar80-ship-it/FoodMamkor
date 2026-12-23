// @ts-check
// MEH-3177: /settings is a client page, which cannot export metadata, so this
// server layout carries its noindex. robots.txt blocks crawling, but a blocked
// URL that is linked can still be listed without noindex.
import { getTranslations } from "next-intl/server";
import RouteMessagesProvider from "@/components/i18n/RouteMessagesProvider";
import { routeMessages } from "@/lib/client-messages";

/** @param {{ params: Promise<{ locale: string }> }} props */
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "settings.common" });
  // MEH-4467 (WCAG 2.4.2): the page's own heading; it carried the home page's title.
  return { title: t("page_heading"), robots: { index: false, follow: false } };
}

/** @param {{ children: import("react").ReactNode }} props */
export default function SettingsLayout({ children }) {
  // MEH-4088: this route's own message namespaces (lib/client-messages.js).
  return (
    <RouteMessagesProvider pick={routeMessages("settings")}>
      {children}
    </RouteMessagesProvider>
  );
}
