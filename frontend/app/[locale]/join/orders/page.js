// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CaretDown, Check } from "@phosphor-icons/react/ssr";
import SeedMark from "@/components/brand/SeedMark";
import { Link } from "@/i18n/navigation";
import BackLink from "@/components/ui/BackLink";
import { GUIDE_CARD as CARD, GUIDE_LINK as LINK, Shot as GuideShot, Step } from "@/components/join/ToolGuide";
import SectionHeading from "@/components/ui/SectionHeading";
import SectionAnchorNav from "@/components/SectionAnchorNav";
import Timeline, { TimelineStep } from "@/components/ui/Timeline";
import { ORDERS_GUIDE_NUMBERS, ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import { ORDER_STYLE_IDS } from "@/lib/order-style";
import { PRICING_PATH } from "@/lib/pricing";
import { pricingCopyValuesToday } from "@/lib/pricing-today";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";
import PageTitle from "@/components/ui/PageTitle";

/**
 * Module:   join/orders/page
 * Purpose:  «איך מקבלים הזמנות דרך מהמקור» — how a business takes orders
 *           through the site, for people who are not technical (MEH-3981,
 *           mockup v4 approved by Sapir 27/11). Order: what it is + three
 *           short answers (cost, no answer, stopping) → what the customer
 *           does → what the business gets → after approving → 5 setup
 *           steps → telling customers → questions → CTAs.
 * Touches:  nothing — a static server page, no fetch. Screenshots are
 *           frontend/public/join/orders/*.webp (Hebrew UI, 27/11).
 * Does NOT: state a number of its own. Hours and the staff cap come from
 *           lib/orders-guide.js, the notice days from lib/pricing.js.
 * Related:  app/[locale]/join/pricing/page.js (the sibling page) ·
 *           docs/features/product-orders.md.
 * History:  MEH-3981 (creation, 2026-11-27) · MEH-4316 (Step, Shot and the
 *           card / link looks moved to components/join/ToolGuide.jsx, shared
 *           with /join/rescue and /join/group-buys).
 *
 * DO NOT link this page from the header or the footer (placement, Sapir
 * 27/11). Entry points: the «הזמנות» tab in the dashboard, OrdersIntroCard,
 * the product_orders row on /join, and outreach message 2.
 */

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildSeoPageMetadata(locale, { namespace: "seo.orders_guide", path: ORDERS_GUIDE_PATH });
}

const CTA = "inline-flex min-h-touch items-center justify-center rounded-full bg-primary px-8 py-3 font-medium text-white transition hover:bg-primary-dark focus-ring";
const DASHBOARD_ORDERS = "/producer/dashboard/orders";

/** @type {Record<string, { src: string, width: number, height: number }>} */
const SHOTS = {
  customer_1: { src: "/join/orders/customer-1-page.webp", width: 780, height: 1158 },
  customer_2: { src: "/join/orders/customer-2-bar.webp", width: 780, height: 808 },
  customer_3: { src: "/join/orders/customer-3-form.webp", width: 780, height: 1328 },
  owner_nav: { src: "/join/orders/owner-nav.webp", width: 780, height: 180 },
  owner_order: { src: "/join/orders/owner-order.webp", width: 716, height: 712 },
  setup_1: { src: "/join/orders/setup-1-business-id.webp", width: 716, height: 250 },
  setup_2: { src: "/join/orders/setup-2-windows.webp", width: 716, height: 860 },
  setup_3: { src: "/join/orders/setup-3-products.webp", width: 716, height: 1000 },
  setup_4: { src: "/join/orders/setup-4-enable.webp", width: 716, height: 110 },
  setup_5: { src: "/join/orders/setup-5-preview.webp", width: 780, height: 720 },
};
// MEH-4574: the objections first (WhatsApp, Wolt, effort, a missed order), then the how-to.
const FAQ = ["whatsapp", "wolt", "hard", "missed", "no_show", "cancel", "delivery", "shabbat", "friday", "receipts", "staff", "mcp"];
// Sapir 12/12: the owner's AI assistant can list, confirm and decline orders
// and change order times (backend/app/services/mcp_owner_orders.py,
// mcp_owner_page_writes.py), so the answer links to the /mcp page.
const MCP_PATH = "/mcp";
const ACTIONS = ["confirm", "propose", "decline"];
// MEH-4432: staff with an account, a copy by WhatsApp or email, a courier.
const MORE_WAYS = ["staff", "copy", "courier"];
const AFTER_STEPS = ["approved", "day_before", "ready", "handed", "review"];
// Steps that happen only for some orders: the reminder (approved at least 26 h
// before the slot, outbox DAY_BEFORE_MIN_NOTICE), «ready» (pickup only), the review email (customers with an account).
const SOMETIMES = ["day_before", "ready", "review"];

/** @param {{ id: string, alt: string }} props */
function OrdersShot({ id, alt }) {
  return <GuideShot shot={SHOTS[id]} alt={alt} />;
}

/** @param {{ label?: string, text: string, testId: string }} props */
function Message({ label, text, testId }) {
  return (
    <figure className="max-w-md rounded-lg rounded-es-none bg-primary/10 px-4 py-3" data-testid={testId}>
      {label ? <figcaption className="mb-1 text-xs text-fg-muted">{label}</figcaption> : null}
      <p className="whitespace-pre-line text-sm leading-relaxed text-text">{text}</p>
    </figure>
  );
}

export default async function OrdersGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "orders_guide" });
  // The button names and the cost question are the ones the business already
  // reads in the dashboard and on /join, so they cannot drift apart.
  const tActions = await getTranslations({ locale, namespace: "dashboard.producer.orders.actions" });
  const tFaq = await getTranslations({ locale, namespace: "join.faq" });
  const tBusiness = await getTranslations({ locale, namespace: "about_business" });
  const v = { ...(await pricingCopyValuesToday()), ...ORDERS_GUIDE_NUMBERS };
  const tOrderStatus = await getTranslations({ locale, namespace: "order_status" });
  // Sapir 12/12: the three ways to take orders are the dashboard's own
  // «איך מזמינים אצלכם?» answers (lib/order-style.js), read with their own
  // strings, so a style added or renamed there shows here too.
  const tStyle = await getTranslations({ locale, namespace: "dashboard.producer.orders.style" });
  // The buttons the timeline names, read from where the business and the
  // customer see them, so a rename there renames them here.
  const labels = {
    ready: tActions("ready"),
    handed: tActions("handed"),
    no_show: tActions("no_show"),
    write_review: tOrderStatus("write_review"),
  };
  /** @param {string} href @param {string} testId */
  const linkTo = (href, testId) =>
    (function RichLink(/** @type {import("react").ReactNode} */ chunks) {
      return <Link href={href} className={LINK} data-testid={testId}>{chunks}</Link>;
    });
  /** @param {import("react").ReactNode} chunks */
  const bold = (chunks) => <b className="font-semibold text-text">{chunks}</b>;
  /** @param {string} key */
  const see = (key) => (
    <p className="text-sm leading-relaxed text-text/85">
      <b className="font-semibold text-text">{t("see")}</b> {t(key)}
    </p>
  );
  /** @param {string} key */
  const after = (key) => <p className="text-sm leading-relaxed text-text/85">{t(key)}</p>;

  return (
    <div className="min-h-svh bg-background text-text" data-testid="orders-guide-page">
      <div className="mx-auto max-w-2xl px-4 pb-16 pt-12 sm:px-6 sm:pt-16">
        <header className="mb-8 text-center">
          <SeedMark size={48} className="mx-auto mb-4" />
          <p className="mb-3 text-sm font-medium text-accent">{tBusiness("eyebrow")}</p>
          <PageTitle kind="hero" className="mb-4 text-balance">
            {t("h1")}
          </PageTitle>
          <p className="mx-auto max-w-xl leading-relaxed text-text/85">{t("lead")}</p>
          <ul className="mt-5 flex flex-wrap justify-center gap-2" data-testid="orders-guide-chips">
            {["chip_pay", "chip_approve", "chip_off"].map((key) => (
              <li key={key} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-card px-3 py-1 text-sm">
                <Check size={14} weight="bold" className="text-primary" aria-hidden="true" />
                {t(key)}
              </li>
            ))}
          </ul>
          <p className="mt-5 text-sm text-text/85">{t.rich("fit", { link: linkTo("/register/producer", "orders-guide-register") })}</p>
          <p className="mt-5">
            <Link href={DASHBOARD_ORDERS} className={CTA} data-testid="orders-guide-cta">{t("cta")}</Link>
          </p>
        </header>

        {/* Design pass 09/12: the page runs ~8,900px at 390, and «what do I
            have to do» (the setup steps) sat four screens down. A sticky row
            of the page's own section titles reaches each one in a tap; nothing
            on the page moves or goes. */}
        <SectionAnchorNav
          ariaLabel={t("nav_label")}
          className="-mx-4 mb-8 px-4 sm:-mx-6 sm:px-6"
          items={[
            { id: "styles", label: t("styles_title") },
            { id: "customer", label: t("customer_title") },
            { id: "owner", label: t("owner_title") },
            { id: "after", label: t("after_title") },
            { id: "setup", label: t("setup_title") },
            { id: "faq", label: t("faq_title") },
          ]}
        />

        <section aria-label={t("answers_label")} className={`${CARD} mb-12 flex flex-col gap-3 leading-relaxed`} data-testid="orders-guide-answers">
          <p><b className="font-semibold">{tFaq("q_cost")}</b> {t.rich("cost_body", { ...v, link: linkTo(PRICING_PATH, "orders-guide-pricing") })}</p>
          <p><b className="font-semibold">{t("late_title")}</b> {t("late_body", v)}</p>
          <p><b className="font-semibold">{t("stop_title")}</b> {t("stop_body")}</p>
        </section>

        <section id="styles" className="mb-12 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]" data-testid="orders-guide-styles">
          <SectionHeading className="mb-2">{t("styles_title")}</SectionHeading>
          <p className="mb-4 leading-relaxed text-text/85">{t("styles_lead")}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {ORDER_STYLE_IDS.map((id) => (
              <div key={id} className={`${CARD} leading-relaxed`} data-testid="orders-guide-style" data-style={id}>
                <p className="mb-1 font-semibold">{tStyle(id)}</p>
                <p className="text-sm text-text/85">{tStyle(`${id}_hint`)}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="customer" className="mb-12 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]" data-testid="orders-guide-customer">
          <SectionHeading className="mb-4">{t("customer_title")}</SectionHeading>
          <ol className="flex flex-col gap-4">
            <Step n={1} title={t("customer_1")}><OrdersShot id="customer_1" alt={t("customer_1_alt")} /></Step>
            <Step n={2} title={t("customer_2")}><OrdersShot id="customer_2" alt={t("customer_2_alt")} /></Step>
            <Step n={3} title={t("customer_3")}>
              <OrdersShot id="customer_3" alt={t("customer_3_alt")} />
              {after("customer_3_after")}
            </Step>
          </ol>
        </section>

        <section id="owner" className="mb-12 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]" data-testid="orders-guide-owner">
          <SectionHeading className="mb-4">{t("owner_title")}</SectionHeading>
          <div className="mb-4 flex flex-col gap-2">
            <p className="leading-relaxed text-text/85" data-testid="orders-guide-owner-auto">{t("owner_auto")}</p>
            <Message label={t("owner_wa_label")} text={t("owner_wa")} testId="orders-guide-owner-message" />
            {after("owner_wa_after")}
          </div>
          <ul className="flex flex-col gap-4">
            <Step title={t("owner_nav")}>
              <OrdersShot id="owner_nav" alt={t("owner_nav_alt")} />
              {after("owner_nav_after")}
            </Step>
            <Step title={t("owner_order")}>
              <OrdersShot id="owner_order" alt={t("owner_order_alt")} />
              <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
                {ACTIONS.map((key) => (
                  <div key={key} className="rounded-md border border-border px-3 py-2">
                    <dt className="font-semibold text-action-primary">{tActions(key)}</dt>
                    <dd className="text-text/85">{t(`action_${key}_body`)}</dd>
                  </div>
                ))}
              </dl>
              {after("owner_estimate")}
            </Step>
          </ul>
        </section>

        <section id="after" className="mb-12 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]" data-testid="orders-guide-after">
          {/* Read after deciding: one row until tapped, so the setup steps
              below are not two screens further down. */}
          <details className="group/after">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded focus-ring [&::-webkit-details-marker]:hidden">
              <SectionHeading>{t("after_title")}</SectionHeading>
              <CaretDown size={20} weight="bold" aria-hidden="true" className="shrink-0 text-primary transition-transform group-open/after:rotate-180 motion-reduce:transition-none" />
            </summary>
            <div className="mt-4 flex flex-col gap-4">
          <p className="leading-relaxed text-text/85">{t("after_intro")}</p>
          {/* MEH-4034: the steps in the order they happen, as in the dashboard's «מה הלקוחות מקבלים» */}
          <Timeline testId="orders-guide-after-steps">
            {AFTER_STEPS.map((key) => (
              <TimelineStep key={key} title={t(`after_steps.${key}.title`)} side={SOMETIMES.includes(key)} testId="orders-guide-after-step">
                <p className="text-sm leading-relaxed text-text/85">{t.rich(`after_steps.${key}.body`, { b: bold, ...labels, ...v })}</p>
                {key === "approved" ? <Message text={t("after_wa")} testId="orders-guide-customer-message" /> : null}
              </TimelineStep>
            ))}
          </Timeline>
            </div>
          </details>
        </section>

        <section id="setup" className="mb-12 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]" data-testid="orders-guide-setup">
          <SectionHeading className="mb-2">{t("setup_title")}</SectionHeading>
          <p className="mb-4 leading-relaxed text-text/85">{t("setup_lead")}</p>
          <ol className="flex flex-col gap-4">
            <Step n={1} title={t("setup_1")}>
              <OrdersShot id="setup_1" alt={t("setup_1_alt")} />
              <p className="text-sm leading-relaxed text-text/85">{t.rich("setup_1_body", { link: linkTo("/contact", "orders-guide-contact-inline") })}</p>
            </Step>
            <Step n={2} title={t("setup_2")}>
              <OrdersShot id="setup_2" alt={t("setup_2_alt")} />
              {after("setup_2_body")}
              {see("setup_2_see")}
            </Step>
            <Step n={3} title={t("setup_3")}>
              <OrdersShot id="setup_3" alt={t("setup_3_alt")} />
              {after("setup_3_body")}
              {see("setup_3_see")}
            </Step>
            <Step n={4} title={t("setup_4")}>
              <OrdersShot id="setup_4" alt={t("setup_4_alt")} />
              {after("setup_4_body")}
              {see("setup_4_see")}
            </Step>
            <Step n={5} title={t("setup_5")}>
              <OrdersShot id="setup_5" alt={t("setup_5_alt")} />
              {after("setup_5_body")}
            </Step>
          </ol>
        </section>

        {/* MEH-4432: who else can get the orders, and how. The owner card
            «לשלוח הזמנות גם למישהו נוסף» links here (#more). */}
        <section id="more" className="mb-12 scroll-mt-24" data-testid="orders-guide-more">
          <SectionHeading className="mb-2">{t("more_title")}</SectionHeading>
          <p className="mb-4 leading-relaxed text-text/85">{t("more_lead")}</p>
          <div className="flex flex-col gap-3">
            {MORE_WAYS.map((key) => (
              <div key={key} className={`${CARD} leading-relaxed`} data-testid="orders-guide-more-way">
                <p className="mb-1 font-semibold">{t(`more_${key}_title`)}</p>
                <p className="text-text/85">{t(`more_${key}_body`, v)}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="mb-12" data-testid="orders-guide-share">
          <SectionHeading className="mb-2">{t("share_title")}</SectionHeading>
          <p className="leading-relaxed text-text/85">{t("share_body")}</p>
        </section>

        <section id="faq" className="mb-12 scroll-mt-[calc(var(--chrome-top,82px)_+_var(--section-nav-h,68px))]" data-testid="orders-guide-faq">
          <SectionHeading className="mb-4">{t("faq_title")}</SectionHeading>
          <div className="flex flex-col gap-2">
            {FAQ.map((key) => (
              <details key={key} className={`${CARD} group`} data-testid="orders-guide-faq-item">
                <summary className="-my-2.5 md:my-0 py-2.5 md:py-0 cursor-pointer font-semibold text-text focus-ring rounded-sm">{t(`faq_${key}_q`)}</summary>
                <p className="mt-2 leading-relaxed text-text/85">
                  {key === "mcp" ? t.rich("faq_mcp_a", { link: linkTo(MCP_PATH, "orders-guide-mcp") }) : t(`faq_${key}_a`, v)}
                </p>
              </details>
            ))}
          </div>
        </section>

        <div className="mb-10 flex flex-col items-center gap-3">
          <Link href={DASHBOARD_ORDERS} className={CTA} data-testid="orders-guide-cta-bottom">{t("cta")}</Link>
          <p className="text-text/85">{t.rich("contact_line", { link: linkTo("/contact", "orders-guide-contact") })}</p>
        </div>

        <p className="text-center">
          <BackLink href="/join" label={t("back_link")} data-testid="orders-guide-back" />
        </p>
      </div>
    </div>
  );
}
