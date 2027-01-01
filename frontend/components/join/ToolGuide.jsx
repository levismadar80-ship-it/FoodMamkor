// @ts-check
/**
 * Module:   join/ToolGuide
 * Purpose:  The «how it works» page of one business tool under /join
 *           (/join/rescue, /join/group-buys — MEH-4316), and the blocks the
 *           orders page (/join/orders, MEH-3981) shares with them: Step and
 *           Shot. One layout, so three explainer pages read the same way:
 *           the title beside the page a customer sees → three short answers →
 *           the customer's screens in order → what you get → setup steps →
 *           (handover) → questions → CTAs.
 * Touches:  nothing — server component, no fetch. Copy lives in one
 *           messages namespace per page (`<ns>.*`, keys named below).
 * Does NOT: state a price or a number of its own. The cost answer says only
 *           that the launch is free (Sapir 4/12: no «עמלה», no notice-days
 *           line on these pages), so it links to no price list.
 * Related:  app/[locale]/join/orders/page.js · lib/tool-guides.js (paths).
 * History:  MEH-4316 (creation, 2026-12-04); MEH-4467 (real screens lead,
 *           plain rows instead of boxes, 24/12/2026).
 */
import Image from "next/image";
import { getTranslations } from "next-intl/server";
import { CaretDown } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import JoinLink from "@/components/join/JoinLink"; // MEH-4467
import { JOIN_CTA } from "@/components/join/join-cta";
import SampleScreen from "@/components/join/SampleScreen";
import RememberGuide from "@/components/RememberGuide";
import BackLink from "@/components/ui/BackLink";
import Heading from "@/components/ui/Heading";
import SectionHeading from "@/components/ui/SectionHeading";
import StepNumber from "@/components/ui/StepNumber";
import PageTitle from "@/components/ui/PageTitle";

export const GUIDE_CARD = "rounded-lg border border-border bg-surface-card p-4 sm:p-5";
export const GUIDE_LINK = "tap-area font-medium text-action-primary text-link focus-ring rounded-sm";

const WRAP = "mx-auto w-full max-w-5xl px-4 sm:px-6";

/** @typedef {{ src: string, width: number, height: number }} GuideShot */

/** @param {{ shot: GuideShot, alt: string }} props */
export function Shot({ shot, alt }) {
  return (
    <div className="mx-auto w-full max-w-[20rem] overflow-hidden rounded-md border border-border bg-surface-card sm:mx-0">
      <Image src={shot.src} width={shot.width} height={shot.height} alt={alt} sizes="320px" className="block h-auto w-full" />
    </div>
  );
}

/** @param {{ n?: number, title: string, children?: import("react").ReactNode, testId?: string }} props */
export function Step({ n, title, children, testId }) {
  return (
    <li className={`${GUIDE_CARD} flex flex-col gap-3`} data-testid={testId}>
      <Heading level={3} className="flex items-center gap-2">
        {n ? <StepNumber n={n} /> : null}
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
 *   shots: Record<string, GuideShot>, sampleLabel: string,
 *   body: (key: string) => import("react").ReactNode,
 * }} Ctx
 */

/**
 * One of the page's screens, by its key; nothing when the page has no such picture.
 * @param {{ ctx: Ctx, shotKey: string, priority?: boolean, className?: string }} props
 */
function Screen({ ctx, shotKey, priority = false, className = "" }) {
  const { t, shots, sampleLabel } = ctx;
  const shot = shots[shotKey];
  if (!shot) return null;
  return (
    <SampleScreen className={className} screen={shot} alt={t(`${shotKey}_alt`)} label={sampleLabel} priority={priority} />
  );
}

/** A section whose title stands beside its content on a wide screen.
 * @param {{ title: string, lead?: string, id?: string, testId: string, children: import("react").ReactNode }} props */
function SideSection({ title, lead, id, testId, children }) {
  return (
    <section id={id} className="grid scroll-mt-24 gap-x-12 gap-y-6 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]" data-testid={testId}>
      <div>
        <SectionHeading className="text-balance">{title}</SectionHeading>
        {lead ? <p className="mt-3 leading-relaxed text-text/85">{lead}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** The first screen: the title and, beside it, the page a customer sees.
 * @param {{ ctx: Ctx }} props */
function GuideHeader({ ctx }) {
  const { t, testId, ctaHref } = ctx;
  return (
    <header className={`${WRAP} grid items-start gap-x-16 gap-y-10 pt-8 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] md:pt-16`}>
      <div className="md:pt-8">
        <PageTitle kind="hero" className="text-balance">{t("h1")}</PageTitle>
        <p className="mt-4 max-w-[31em] leading-relaxed text-text/85 md:mt-6 md:text-lg">{t("lead")}</p>
        <p className="mt-6">
          <Link href={ctaHref} className={JOIN_CTA} data-testid={`${testId}-cta`}>{t("cta")}</Link>
        </p>
        <p className="mt-4 max-w-md text-sm leading-relaxed text-text/85">{t.rich("fit", { link: (/** @type {import("react").ReactNode} */ chunks) => <JoinLink href="/register/producer" placement={testId} className={GUIDE_LINK} data-testid={`${testId}-register`}>{chunks}</JoinLink> })}</p>
      </div>
      {/* On a wide screen the picture runs into the band below it, like a page cut by the fold. */}
      <div className="md:-mb-16 md:row-span-2">
        <Screen ctx={ctx} shotKey="hero" priority />
      </div>
      <ul className="flex flex-col gap-2 self-end border-t border-border pt-5 font-medium md:mb-16 md:max-w-md" data-testid={`${testId}-chips`}>
        {["chip_pay", "chip_2", "chip_3"].map((key) => <li key={key}>{t(key)}</li>)}
      </ul>
    </header>
  );
}

/** What owners ask first, on the darker cream.
 * @param {{ ctx: Ctx, answers: string[] }} props */
function Answers({ ctx, answers }) {
  const { t, testId } = ctx;
  return (
    <section aria-label={t("answers_label")} className="mt-12 bg-background-alt md:mt-0" data-testid={`${testId}-answers`}>
      <div className={`${WRAP} grid gap-8 py-10 md:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] md:gap-x-16 md:py-16`}>
        <dl className="flex flex-col gap-6">
          {answers.map((key) => (
            <div key={key}>
              <dt className="text-lg font-semibold leading-snug">{t(`answer_${key}_q`)}</dt>
              <dd className="mt-1 max-w-[31em] leading-relaxed">{t(`answer_${key}_a`)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/** The customer's side, as the screens themselves in the order they come.
 * @param {{ ctx: Ctx, keys: string[] }} props */
function CustomerScreens({ ctx, keys }) {
  const { t, testId, body } = ctx;
  return (
    <section data-testid={`${testId}-customer`}>
      <SectionHeading>{t("customer_title")}</SectionHeading>
      <ol className="mt-6 grid gap-x-8 gap-y-12 md:mt-8 md:grid-cols-3">
        {keys.map((key, i) => (
          // The three pictures start on one line: the texts share a row (subgrid),
          // so nothing holds space for a text that is shorter.
          <li key={key} className="flex flex-col gap-4 md:row-span-2 md:grid md:grid-rows-subgrid">
            <div className="flex items-baseline gap-3">
              <span aria-hidden="true" className="numeric font-headline-lg text-headline-lg font-bold leading-none text-primary">{i + 1}</span>
              <div>
                <Heading level={3}>{t(key)}</Heading>
                {body(`${key}_body`)}
              </div>
            </div>
            <Screen ctx={ctx} shotKey={key} />
          </li>
        ))}
      </ol>
      {t.has("customer_after") ? <p className="mt-8 max-w-[31em] leading-relaxed text-text/85">{t("customer_after")}</p> : null}
    </section>
  );
}

/** Rows between hairlines: a title and its line, no box around each, and the
 * row's own screen under it when the page has one (`owner_codes`, MEH-4316).
 * @param {{ ctx: Ctx, rows: { key: string, title: string }[], numbered?: boolean }} props */
function GuideRows({ ctx, rows, numbered = false }) {
  const List = numbered ? "ol" : "ul";
  return (
    <List className="divide-y divide-border border-y border-border">
      {rows.map(({ key, title }, i) => (
        <li key={key} className="flex gap-4 py-4">
          {numbered ? <span aria-hidden="true" className="numeric w-5 shrink-0 font-semibold text-primary">{i + 1}</span> : null}
          <div>
            <Heading level={3}>{title}</Heading>
            {ctx.body(`${key}_body`)}
            <Screen ctx={ctx} shotKey={key} className="mt-4 max-w-xs" />
          </div>
        </li>
      ))}
    </List>
  );
}

/** @param {{ ctx: Ctx, ownerItems: string[] }} props */
function OwnerSection({ ctx, ownerItems }) {
  const { t, testId } = ctx;
  return (
    <section className="grid items-start gap-x-16 gap-y-8 md:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]" data-testid={`${testId}-owner`}>
      <div>
        <SectionHeading className="mb-6">{t("owner_title")}</SectionHeading>
        <GuideRows ctx={ctx} rows={ownerItems.map((k) => ({ key: `owner_${k}`, title: t(`owner_${k}_title`) }))} />
      </div>
      <Screen ctx={ctx} shotKey="owner" className="max-w-md md:justify-self-end" />
    </section>
  );
}

/** @param {{ ctx: Ctx, handover: string[] }} props */
function Handover({ ctx, handover }) {
  const { t, testId } = ctx;
  if (!handover.length) return null;
  return (
    <SideSection title={t("handover_title")} testId={`${testId}-handover`}>
      <ul className="divide-y divide-border border-y border-border">
        {handover.map((key) => <li key={key} className="max-w-[31em] py-4 leading-relaxed">{t(`handover_${key}`)}</li>)}
      </ul>
    </SideSection>
  );
}

/** @param {{ ctx: Ctx, faq: string[] }} props */
function Faq({ ctx, faq }) {
  const { t, testId } = ctx;
  return (
    <SideSection title={t("faq_title")} testId={`${testId}-faq`}>
      <div className="divide-y divide-border border-y border-border">
        {faq.map((key) => (
          <details key={key} className="group" data-testid={`${testId}-faq-item`}>
            <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-3 font-semibold text-text focus-ring [&::-webkit-details-marker]:hidden">
              {t(`faq_${key}_q`)}
              <CaretDown size={18} className="shrink-0 text-fg-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
            </summary>
            <p className="max-w-[31em] pb-5 leading-relaxed text-text/85">{t(`faq_${key}_a`)}</p>
          </details>
        ))}
      </div>
    </SideSection>
  );
}

/** @param {{ ctx: Ctx, tOrders: any }} props */
function GuideFooter({ ctx, tOrders }) {
  const { t, testId, ctaHref, linkTo } = ctx;
  return (
    <div className="flex flex-col items-start gap-x-8 gap-y-4 md:flex-row md:items-center">
      <Link href={ctaHref} className={JOIN_CTA} data-testid={`${testId}-cta-bottom`}>{t("cta")}</Link>
      <p className="text-text/85">{tOrders.rich("contact_line", { link: linkTo("/contact", `${testId}-contact`) })}</p>
      <p className="md:ms-auto"><BackLink href="/join" label={tOrders("back_link")} data-testid={`${testId}-back`} /></p>
    </div>
  );
}

/**
 * @param {{
 *   locale: string, ns: string, path: string, testId: string, ctaHref: string,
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
export default async function ToolGuide({ locale, ns, path, testId, ctaHref, answers, customerSteps, ownerItems, setupSteps, handover = [], faq, shots = {} }) {
  const t = await guideTranslator(locale, ns);
  const tJoin = await getTranslations({ locale, namespace: "join" });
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
    shots,
    sampleLabel: tJoin("features.sample_label"),
    body: (key) => (t.has(key) ? <p className="mt-1 max-w-[31em] text-sm leading-relaxed text-text/85">{t(key)}</p> : null),
  };
  return (
    <div className="min-h-svh bg-background text-text" data-testid={testId}>
      <RememberGuide href={path} />
      <GuideHeader ctx={ctx} />
      <Answers ctx={ctx} answers={answers} />
      <div className={`${WRAP} flex flex-col gap-16 pb-16 pt-14 md:gap-28 md:pb-24 md:pt-24`}>
        <CustomerScreens ctx={ctx} keys={range(customerSteps).map((n) => `customer_${n}`)} />
        <OwnerSection ctx={ctx} ownerItems={ownerItems} />
        <SideSection id="setup" title={t("setup_title")} lead={t("setup_lead")} testId={`${testId}-setup`}>
          <GuideRows ctx={ctx} rows={range(setupSteps).map((n) => ({ key: `setup_${n}`, title: t(`setup_${n}`) }))} numbered />
          {t.has("setup_option") && (
            <div className="mt-6 rounded-lg bg-background-alt p-4" data-testid={`${testId}-setup-option`}>
              <Heading level={3}>{t("setup_option")}</Heading>
              {ctx.body("setup_option_body")}
            </div>
          )}
        </SideSection>
        <Handover ctx={ctx} handover={handover} />
        <Faq ctx={ctx} faq={faq} />
        <GuideFooter ctx={ctx} tOrders={tOrders} />
      </div>
    </div>
  );
}
