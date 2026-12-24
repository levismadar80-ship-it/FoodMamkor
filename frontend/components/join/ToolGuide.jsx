// @ts-check
/**
 * Module:   join/ToolGuide
 * Purpose:  The «how it works» page of one business tool under /join
 *           (/join/rescue, /join/group-buys — MEH-4316), and the blocks the
 *           orders page (/join/orders, MEH-3981) shares with them: Step and
 *           Shot. One layout, so three explainer pages read the same way:
 *           what it is + three short answers → what the customer does →
 *           what you get → setup steps → (handover) → questions → CTAs.
 * Touches:  nothing — server component, no fetch. Copy lives in one
 *           messages namespace per page (`<ns>.*`, keys named below).
 * Does NOT: state a price or a number of its own. The cost answer says only
 *           that the launch is free (Sapir 4/12: no «עמלה», no notice-days
 *           line on these pages), so it links to no price list.
 * Related:  app/[locale]/join/orders/page.js · lib/tool-guides.js (paths).
 * History:  MEH-4316 (creation, 2026-12-04).
 */
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { Check } from "@phosphor-icons/react/ssr";
import SeedMark from "@/components/brand/SeedMark";
import { Link } from "@/i18n/navigation";
import JoinLink from "@/components/join/JoinLink"; // MEH-4467
import BackLink from "@/components/ui/BackLink";
import Heading from "@/components/ui/Heading";
import SectionHeading from "@/components/ui/SectionHeading";
import PageTitle from "@/components/ui/PageTitle";

export const GUIDE_CARD = "rounded-lg border border-border bg-surface-card p-4 sm:p-5";
export const GUIDE_LINK = "font-medium text-action-primary underline underline-offset-4 hover:no-underline focus-ring rounded-sm";
const CTA = "inline-flex min-h-touch items-center justify-center rounded-full bg-primary px-8 py-3 font-medium text-white transition hover:bg-primary-dark focus-ring";

/** @typedef {{ src: string, width: number, height: number }} GuideShot */

/** @param {{ shot: GuideShot, alt: string }} props */
export function Shot({ shot, alt }) {
  return (
    <div className="max-h-[22rem] overflow-hidden rounded-md border border-border bg-surface-card">
      <Image src={shot.src} width={shot.width} height={shot.height} alt={alt} sizes="(max-width: 640px) 100vw, 600px" className="block h-auto w-full" />
    </div>
  );
}

/** @param {{ n?: number, title: string, children?: import("react").ReactNode, testId?: string }} props */
export function Step({ n, title, children, testId }) {
  return (
    <li className={`${GUIDE_CARD} flex flex-col gap-3`} data-testid={testId}>
      <Heading level={3} className="flex items-center gap-2">
        {n ? (
          <span aria-hidden="true" className="numeric inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-white">
            {n}
          </span>
        ) : null}
        <span>{title}</span>
      </Heading>
      {children}
    </li>
  );
}

/**
 * MEH-4316: a line the guides say in the same words is kept once, in the
 * page that owns it, and read from there when the page's own namespace has
 * no such key (messages-hygiene-guard: one string, one key). Key → [namespace, key].
 */
const SHARED = {
  answers_label: ["orders_guide", "answers_label"],
  chip_pay: ["orders_guide", "chip_pay"],
  fit: ["orders_guide", "fit"],
  customer_title: ["orders_guide", "customer_title"],
  owner_title: ["orders_guide", "owner_title"],
  faq_title: ["orders_guide", "faq_title"],
  faq_receipts_q: ["orders_guide", "faq_receipts_q"],
  faq_receipts_a: ["orders_guide", "faq_receipts_a"],
  answer_cost_q: ["join", "faq.q_cost"],
  faq_prepay_q: ["rescue_guide", "faq_prepay_q"],
};

/**
 * The page's translator, falling back to SHARED for the keys it lacks.
 * @param {string} locale @param {string} ns
 */
async function guideTranslator(locale, ns) {
  const own = await getTranslations({ locale, namespace: ns });
  /** @type {Record<string, any>} */
  const others = {};
  for (const [otherNs] of Object.values(SHARED)) others[otherNs] ??= await getTranslations({ locale, namespace: otherNs });
  /** @param {string} key */
  const pick = (key) => (own.has(key) || !SHARED[key] ? [own, key] : [others[SHARED[key][0]], SHARED[key][1]]);
  /** @param {string} key @param {any} [values] */
  const t = (key, values) => { const [tr, k] = pick(key); return tr(k, values); };
  t.rich = (/** @type {string} */ key, /** @type {any} */ values) => { const [tr, k] = pick(key); return tr.rich(k, values); };
  t.has = (/** @type {string} */ key) => own.has(key) || Boolean(SHARED[key]);
  return t;
}

/** @param {number} n */
const range = (n) => Array.from({ length: n }, (_, i) => i + 1);

/**
 * @typedef {{
 *   t: any, testId: string, ctaHref: string,
 *   linkTo: (href: string, id: string) => (chunks: import("react").ReactNode) => import("react").ReactNode,
 *   shotFor: (key: string) => import("react").ReactNode,
 *   body: (key: string) => import("react").ReactNode,
 * }} Ctx
 */

/** @param {{ ctx: Ctx, eyebrow: string }} props */
function GuideHeader({ ctx, eyebrow }) {
  const { t, testId, ctaHref, linkTo } = ctx;
  return (
    <header className="mb-8 text-center">
      <SeedMark size={48} className="mx-auto mb-4" />
      <p className="mb-3 text-sm font-medium text-accent">{eyebrow}</p>
      <PageTitle kind="hero" className="mb-4 text-balance">{t("h1")}</PageTitle>
      <p className="mx-auto max-w-xl leading-relaxed text-text/85">{t("lead")}</p>
      <ul className="mt-5 flex flex-wrap justify-center gap-2" data-testid={`${testId}-chips`}>
        {["chip_pay", "chip_2", "chip_3"].map((key) => (
          <li key={key} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-card px-3 py-1 text-sm">
            <Check size={14} weight="bold" className="text-primary" aria-hidden="true" />
            {t(key)}
          </li>
        ))}
      </ul>
      <p className="mt-5 text-sm text-text/85">{t.rich("fit", { link: (/** @type {import("react").ReactNode} */ chunks) => <JoinLink href="/register/producer" placement={testId} className={GUIDE_LINK} data-testid={`${testId}-register`}>{chunks}</JoinLink> })}</p>
      <p className="mt-5">
        <Link href={ctaHref} className={CTA} data-testid={`${testId}-cta`}>{t("cta")}</Link>
      </p>
    </header>
  );
}

/**
 * One section of numbered (or plain) steps, each a title with its optional
 * shot and body under it.
 * @param {{ ctx: Ctx, section: string, keys: string[], numbered?: boolean, lead?: boolean }} props
 */
function StepsSection({ ctx, section, keys, numbered = true, lead = false }) {
  const { t, testId, shotFor, body } = ctx;
  const List = numbered ? "ol" : "ul";
  return (
    <section id={section === "setup" ? "setup" : undefined} className="mb-12 scroll-mt-24" data-testid={`${testId}-${section}`}>
      <SectionHeading className={lead ? "mb-2" : "mb-4"}>{t(`${section}_title`)}</SectionHeading>
      {lead ? <p className="mb-4 leading-relaxed text-text/85">{t(`${section}_lead`)}</p> : null}
      <List className="flex flex-col gap-4">
        {keys.map((key, i) => (
          <Step key={key} n={numbered ? i + 1 : undefined} title={t(numbered ? key : `${key}_title`)}>
            {shotFor(key)}
            {body(`${key}_body`)}
          </Step>
        ))}
      </List>
      {t.has(`${section}_after`) ? <p className="mt-4 leading-relaxed text-text/85">{t(`${section}_after`)}</p> : null}
    </section>
  );
}

/** @param {{ ctx: Ctx, answers: string[] }} props */
function Answers({ ctx, answers }) {
  const { t, testId } = ctx;
  return (
    <section aria-label={t("answers_label")} className={`${GUIDE_CARD} mb-12 flex flex-col gap-3 leading-relaxed`} data-testid={`${testId}-answers`}>
      {answers.map((key) => (
        <p key={key}><b className="font-semibold">{t(`answer_${key}_q`)}</b> {t(`answer_${key}_a`)}</p>
      ))}
    </section>
  );
}

/** @param {{ ctx: Ctx, handover: string[] }} props */
function Handover({ ctx, handover }) {
  const { t, testId, shotFor } = ctx;
  if (!handover.length) return null;
  return (
    <section className="mb-12" data-testid={`${testId}-handover`}>
      <SectionHeading className="mb-4">{t("handover_title")}</SectionHeading>
      {shotFor("handover")}
      <ul className={`${GUIDE_CARD} mt-4 flex list-disc flex-col gap-2 ps-8 leading-relaxed`}>
        {handover.map((key) => <li key={key}>{t(`handover_${key}`)}</li>)}
      </ul>
    </section>
  );
}

/** @param {{ ctx: Ctx, faq: string[] }} props */
function Faq({ ctx, faq }) {
  const { t, testId } = ctx;
  return (
    <section className="mb-12" data-testid={`${testId}-faq`}>
      <SectionHeading className="mb-4">{t("faq_title")}</SectionHeading>
      <div className="flex flex-col gap-2">
        {faq.map((key) => (
          <details key={key} className={`${GUIDE_CARD} group`} data-testid={`${testId}-faq-item`}>
            <summary className="-my-2.5 md:my-0 py-2.5 md:py-0 cursor-pointer font-semibold text-text focus-ring rounded-sm">{t(`faq_${key}_q`)}</summary>
            <p className="mt-2 leading-relaxed text-text/85">{t(`faq_${key}_a`)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

/** @param {{ ctx: Ctx, tOrders: any }} props */
function GuideFooter({ ctx, tOrders }) {
  const { t, testId, ctaHref, linkTo } = ctx;
  return (
    <>
      <div className="mb-10 flex flex-col items-center gap-3">
        <Link href={ctaHref} className={CTA} data-testid={`${testId}-cta-bottom`}>{t("cta")}</Link>
        <p className="text-text/85">{tOrders.rich("contact_line", { link: linkTo("/contact", `${testId}-contact`) })}</p>
      </div>
      <p className="text-center">
        <BackLink href="/join" label={tOrders("back_link")} data-testid={`${testId}-back`} />
      </p>
    </>
  );
}

/**
 * @param {{
 *   locale: string, ns: string, testId: string, ctaHref: string,
 *   answers: string[], customerSteps: number, ownerItems: string[],
 *   setupSteps: number, handover?: string[], faq: string[],
 *   shots?: Record<string, GuideShot>,
 * }} props
 *   Keys under `<ns>` (a key in SHARED may be left out): h1 lead chip_pay
 *   chip_2 chip_3 fit cta answers_label · answer_<key>_q/_a · customer_title customer_<n> [customer_<n>_body]
 *   [customer_after] · owner_title owner_<item>_title [owner_<item>_body] ·
 *   setup_title setup_lead setup_<n> [setup_<n>_body] · [handover_title
 *   handover_<key>] · faq_title faq_<key>_q/_a. A shot with the same key as
 *   a step (`customer_1`, `setup_2`, `owner_email`) is shown under its
 *   title, with `<key>_alt` as its text.
 */
export default async function ToolGuide({ locale, ns, testId, ctaHref, answers, customerSteps, ownerItems, setupSteps, handover = [], faq, shots = {} }) {
  const t = await guideTranslator(locale, ns);
  const tBusiness = await getTranslations({ locale, namespace: "about_business" });
  const tOrders = await getTranslations({ locale, namespace: "orders_guide" });
  /** @type {Ctx} */
  const ctx = {
    t,
    testId,
    ctaHref,
    linkTo: (href, id) =>
      function RichLink(chunks) {
        return <Link href={href} className={GUIDE_LINK} data-testid={id}>{chunks}</Link>;
      },
    shotFor: (key) => (shots[key] ? <Shot shot={shots[key]} alt={t(`${key}_alt`)} /> : null),
    body: (key) => (t.has(key) ? <p className="text-sm leading-relaxed text-text/85">{t(key)}</p> : null),
  };
  return (
    <div className="min-h-svh bg-background text-text" data-testid={testId}>
      <div className="mx-auto max-w-2xl px-4 pb-16 pt-12 sm:px-6 sm:pt-16">
        <GuideHeader ctx={ctx} eyebrow={tBusiness("eyebrow")} />
        <Answers ctx={ctx} answers={answers} />
        <StepsSection ctx={ctx} section="customer" keys={range(customerSteps).map((n) => `customer_${n}`)} />
        <StepsSection ctx={ctx} section="owner" keys={ownerItems.map((k) => `owner_${k}`)} numbered={false} />
        <StepsSection ctx={ctx} section="setup" keys={range(setupSteps).map((n) => `setup_${n}`)} lead />
        <Handover ctx={ctx} handover={handover} />
        <Faq ctx={ctx} faq={faq} />
        <GuideFooter ctx={ctx} tOrders={tOrders} />
      </div>
    </div>
  );
}
