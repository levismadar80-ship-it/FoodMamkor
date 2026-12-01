// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import HostConfirmClient from "./HostConfirmClient";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-2674: utility page reached only from the «אישור: נקודת מסירה» email
// link (MEH-2673). Same shape as ../unsubscribe: out of the index, token in
// the query string, POSTed from the client so a prefetching GET cannot
// confirm on her behalf.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({
    locale,
    namespace: "delivery_waitlist_host_confirm",
  });
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("meta_title"),
    robots: { index: false, follow: false },
  };
}

export default async function DeliveryWaitlistHostConfirmPage({
  params,
  searchParams,
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const token = typeof sp?.token === "string" ? sp.token : "";
  return <HostConfirmClient token={token} />;
}
