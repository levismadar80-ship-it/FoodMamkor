// @ts-check
/**
 * Module:   help/cancel
 * Purpose:  /help/cancel — where to cancel each kind of transaction made on the
 *           site. Consumer Protection Law s.14ט(ב) asks a remote seller for a
 *           clear cancel link on the home page; the footer links here from
 *           every page. Whether the duty is the site's or the business's is not
 *           settled, so the site takes the careful reading.
 * Does NOT: cancel anything itself, or name a button by hand: each label is
 *           read from the screen that owns it, so a renamed button is renamed
 *           here too.
 * Related:  components/Footer.jsx (the link) · components/legal/LegalPage.jsx.
 * History:  Refs MEH-4467 (creation).
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import LegalPage from "@/components/legal/LegalPage";
import { buildLegalPageMetadata } from "@/lib/legal-page-metadata";
import { rescueBagsEnabled } from "@/lib/rescue";
import { uiNames } from "@/components/ui/UiNames";

const LINK = "text-primary underline";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildLegalPageMetadata(locale, { namespace: "help.cancel", path: "/help/cancel" });
}

export default async function CancelPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  // Each kind names the button of the screen that owns it. One namespace per
  // call: a server read, so none of them is shipped to the browser.
  const [t, order, registration, groupBuys, rescue, kinds, orders] = await Promise.all([
    getTranslations({ locale, namespace: "help.cancel" }),
    getTranslations({ locale, namespace: "order_status" }),
    getTranslations({ locale, namespace: "registration.cancel" }),
    getTranslations({ locale, namespace: "group_buys.detail" }),
    getTranslations({ locale, namespace: "rescue.confirm" }),
    getTranslations({ locale, namespace: "home.whats_on.type" }),
    getTranslations({ locale, namespace: "my_orders.kind" }),
  ]);
  const sections = [
    {
      id: "order",
      title: orders("order"),
      body: uiNames(t.rich("order_body", {
        button: order("cancel"),
        link: (chunks) => <Link href="/my-orders" className={LINK}>{chunks}</Link>,
      })),
    },
    // The words of the order page and the confirmation email: one text for one right.
    { id: "after-receiving", title: t("after_receiving_title"), body: order("return_terms") },
    { id: "registration", title: t("registration_title"), body: uiNames(t("registration_body", { button: registration("confirm") })) },
    { id: "group-buy", title: kinds("group_buy"), body: uiNames(t("group_buy_body", { button: groupBuys("cancel_cta") })) },
    ...(rescueBagsEnabled()
      ? [{ id: "rescue", title: kinds("rescue"), body: uiNames(t("rescue_body", { button: rescue("cancel") })) }]
      : []),
    {
      id: "other",
      title: t("other_title"),
      body: t.rich("other_body", {
        link: (chunks) => <Link href="/contact" className={LINK}>{chunks}</Link>,
      }),
    },
  ];
  return (
    <LegalPage
      testId="cancel-page"
      heading={t("meta_title")}
      dateLines={[t("intro")]}
      sections={sections}
    />
  );
}
