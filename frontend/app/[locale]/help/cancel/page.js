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
import { Receipt, CalendarCheck, UsersThree, Basket, WhatsappLogo } from "@phosphor-icons/react/ssr";
import PageTitle from "@/components/ui/PageTitle";
import { surfaceLook } from "@/components/ui/surface-look";
import { uiNames } from "@/components/ui/UiNames";
import SectionHeading from "@/components/ui/SectionHeading";
import { buildLegalPageMetadata } from "@/lib/legal-page-metadata";
import { rescueBagsEnabled } from "@/lib/rescue";
import ContactUsLink from "@/components/ContactUsLink";

const LINK = "text-primary text-link";
// One card, one title size and one text size for every part of the page.
const CARD = `${surfaceLook("white", "card")} px-4 sm:px-5`;
const TITLE = "text-lg";
const BODY = "mt-1 max-w-read text-text/85 leading-relaxed";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildLegalPageMetadata(locale, { namespace: "help.cancel", path: "/help/cancel" });
}

export default async function CancelPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  // Each kind names the button of the screen that owns it. One namespace per
  // call: a server read, so none of them is shipped to the browser.
  const [t, order, registration, groupBuys, rescue, kinds] = await Promise.all([
    getTranslations({ locale, namespace: "help.cancel" }),
    getTranslations({ locale, namespace: "order_status" }),
    getTranslations({ locale, namespace: "registration.cancel" }),
    getTranslations({ locale, namespace: "group_buys.detail" }),
    getTranslations({ locale, namespace: "rescue.confirm" }),
    getTranslations({ locale, namespace: "home.whats_on.type" }),
  ]);
  // Screen review 1/1/2027: one row per kind, in the order people look for it,
  // each with the same three lines (what, where, which button), all in one
  // card, then what the law says after receiving and what to do when nothing
  // works, in cards of the same look.
  const kindsList = [
    {
      id: "order",
      Icon: Receipt,
      title: t("order_account_title"),
      where: t.rich("order_account_where", { link: (chunks) => <Link href="/my-orders" className={LINK}>{chunks}</Link> }),
      button: order("cancel"),
    },
    { id: "order-guest", Icon: WhatsappLogo, title: t("order_guest_title"), where: t("order_guest_where"), button: order("cancel") },
    { id: "registration", Icon: CalendarCheck, title: t("registration_title"), where: t("registration_where"), button: registration("confirm") },
    { id: "group-buy", Icon: UsersThree, title: kinds("group_buy"), where: t("group_buy_where"), button: groupBuys("cancel_cta") },
    ...(rescueBagsEnabled()
      ? [{ id: "rescue", Icon: Basket, title: kinds("rescue"), where: t("rescue_where"), button: rescue("cancel") }]
      : []),
  ];
  return (
    <section className="min-h-svh" data-testid="cancel-page">
      <div className="read-lines mx-auto max-w-read-page px-4 py-16">
        <PageTitle kind="page" className="mb-2">{t("meta_title")}</PageTitle>
        <p className="mb-8 text-fg-muted">{t("intro")}</p>
        <div className="space-y-4">
          <ul className={`${CARD} divide-y divide-border`}>
            {kindsList.map(({ id, Icon, title, where, button }) => (
              <li key={id} id={id} className="flex scroll-mt-24 items-start gap-3 py-5">
                <Icon size={24} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
                <div className="min-w-0">
                  <SectionHeading size="content" className={TITLE}>{title}</SectionHeading>
                  <p className={BODY}>
                    {where}
                    <br />
                    {uiNames(t("press", { button }))}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {/* The words of the order page and the confirmation email: one text for one right. */}
          <section id="after-receiving" className={`${CARD} scroll-mt-24 py-5`}>
            <SectionHeading size="content" className={TITLE}>{t("after_receiving_title")}</SectionHeading>
            <p className={BODY}>{order("return_terms")}</p>
          </section>
          <section id="other" className={`${CARD} scroll-mt-24 py-5`}>
            <SectionHeading size="content" className={TITLE}>{t("other_title")}</SectionHeading>
            <p className={BODY}>
              {t.rich("other_body", { link: (chunks) => <ContactUsLink className={LINK}>{chunks}</ContactUsLink> })}
            </p>
          </section>
        </div>
      </div>
    </section>
  );
}
