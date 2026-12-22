// @ts-check
import { getTranslations } from "next-intl/server";

import HandoverListClient from "./HandoverListClient";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-4232: the list a business sends to the person who hands its orders over
// (a pickup host, a driver): /he/order/handover#t={token}. As on the buyer's
// order page, the token rides after `#`, so it never reaches a server or a log.
// Private: never indexed, no Referer leaves it, and the title names no one, so
// a link preview in a chat says nothing about the business or its buyers.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "order_handover" });
  return {
    title: t("title"),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default function HandoverListPage() {
  return <HandoverListClient />;
}
