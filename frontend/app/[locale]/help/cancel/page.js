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
import { Receipt, CalendarCheck, UsersThree, Basket } from "@phosphor-icons/react/ssr";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import { buttonLook } from "@/components/ui/button-look";
import { buildLegalPageMetadata } from "@/lib/legal-page-metadata";
import { rescueBagsEnabled } from "@/lib/rescue";

const LINK = "text-primary text-link";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildLegalPageMetadata(locale, { namespace: "help.cancel", path: "/help/cancel" });
}

export default async function CancelPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  // Each kind names the button of the screen that owns it. One namespace per
  // call: a server read, so none of them is shipped to the browser.
  const [t, order, registration, groupBuys, rescue, kinds, orders, myOrders] = await Promise.all([
    getTranslations({ locale, namespace: "help.cancel" }),
    getTranslations({ locale, namespace: "order_status" }),
    getTranslations({ locale, namespace: "registration.cancel" }),
    getTranslations({ locale, namespace: "group_buys.detail" }),
    getTranslations({ locale, namespace: "rescue.confirm" }),
    getTranslations({ locale, namespace: "home.whats_on.type" }),
    getTranslations({ locale, namespace: "my_orders.kind" }),
    getTranslations({ locale, namespace: "my_orders" }),
  ]);
  // Screen review 1/1/2027 ("לסדר ולעצב"): one card per kind, in the order
  // people look for it, with the place and the button on it; the order card
  // carries the way there. What the law says after receiving, and what to do
  // when nothing works, come after the cards.
  const kindsList = [
    {
      id: "order",
      Icon: Receipt,
      title: orders("order"),
      body: t.rich("order_body", {
        button: order("cancel"),
        // The button under the text is the way there; the words stay plain.
        link: (chunks) => chunks,
      }),
      action: { href: "/my-orders", label: myOrders("title") },
    },
    { id: "registration", Icon: CalendarCheck, title: t("registration_title"), body: t("registration_body", { button: registration("confirm") }) },
    { id: "group-buy", Icon: UsersThree, title: kinds("group_buy"), body: t("group_buy_body", { button: groupBuys("cancel_cta") }) },
    ...(rescueBagsEnabled()
      ? [{ id: "rescue", Icon: Basket, title: kinds("rescue"), body: t("rescue_body", { button: rescue("cancel") }) }]
      : []),
  ];
  return (
    <section className="min-h-svh" data-testid="cancel-page">
      <div className="read-lines mx-auto max-w-read-page px-4 py-16">
        <PageTitle kind="page" className="mb-2">{t("meta_title")}</PageTitle>
        <p className="mb-8 text-fg-muted">{t("intro")}</p>
        <ul className="space-y-3">
          {kindsList.map(({ id, Icon, title, body, action }) => (
            <li key={id} id={id} className="scroll-mt-24 rounded-2xl border border-border bg-surface-card p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <Icon size={24} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
                <div className="min-w-0">
                  <SectionHeading size="content" className="text-lg">{title}</SectionHeading>
                  <p className="mt-1 text-text/85 leading-relaxed">{body}</p>
                  {action && (
                    <Link href={action.href} className={`${buttonLook("outlined", "md")} mt-3`}>{action.label}</Link>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
        {/* The words of the order page and the confirmation email: one text for one right. */}
        <section id="after-receiving" className="scroll-mt-24 mt-10">
          <SectionHeading size="content" className="mb-2">{t("after_receiving_title")}</SectionHeading>
          <p className="max-w-read text-text/85 leading-relaxed">{order("return_terms")}</p>
        </section>
        <section id="other" className="scroll-mt-24 mt-10 rounded-2xl bg-background-alt p-4 sm:p-5">
          <SectionHeading size="content" className="mb-2 text-lg">{t("other_title")}</SectionHeading>
          <p className="max-w-read text-text/85 leading-relaxed">
            {t.rich("other_body", { link: (chunks) => <Link href="/contact" className={LINK}>{chunks}</Link> })}
          </p>
        </section>
      </div>
    </section>
  );
}
