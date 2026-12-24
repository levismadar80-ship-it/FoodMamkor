// @ts-check
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChatsCircle, MinusCircle, Storefront } from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import JoinCompare, { JOIN_INSTAGRAM_PATH, PAGE_ROWS } from "@/components/join/JoinCompare";
import { JOIN_CTA } from "@/components/join/join-cta";
import BackLink from "@/components/ui/BackLink";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import { PRICING_PATH } from "@/lib/pricing";
import { pricingCopyValuesToday } from "@/lib/pricing-today";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";

/**
 * Module:   join/instagram/page
 * Purpose:  «I already have Instagram or a WhatsApp group, do I need a shop
 *           too?» as a page of its own, so it can be sent to an owner who asks
 *           and found in search. Says when Instagram is enough and what
 *           Mehamakor does not have, next to what a shop adds.
 * Touches:  nothing: a static server page.
 * Does NOT: own the comparison rows (components/join/JoinCompare.jsx) or the
 *           price answer (join.faq.a_cost, numbers from lib/pricing.js).
 * Related:  app/[locale]/join/page.js and join/tools/page.js (link here).
 * History:  MEH-4574 (creation, 24/12/2026; design pass the same day: the
 *           words are unchanged, the page got a picture, a real table, two
 *           facing panels, a band for the steps. What is missing is a third
 *           panel, and the price a light section of its own: a green closing
 *           band made a long centred paragraph and ran into the green footer.
 *           Order: question → table → who each fits → what is missing →
 *           using both → price).
 *
 * Pictures: the sample shop's own screens (same-origin files; shop-top.webp and
 * shop-products.webp were shot from the demo bakery on staging, 24/12/2026). Each is cut above its contact bar, so the page shows
 * no other company's mark.
 */

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// The two panels that face each other; what is missing is a third under them, in the same box.
const FITS = [
  { key: "enough", Icon: ChatsCircle, items: ["known", "few", "full"] },
  { key: "helps", Icon: Storefront, items: ["asked", "lost", "new"] },
];
const MISSING = ["payment", "delivery", "young"];
const SENTENCE_END = /(?<=\.)\s+/;
const STEPS = ["open", "link", "post"];
const SHOP_SHOT = "/images/join/shop-top.webp";
const PRODUCTS_SHOT = "/images/join/shop-products.webp";
const MAP_SHOT = "/images/join/clip-found-poster.webp";
const WRAP = "mx-auto max-w-5xl px-4 sm:px-6";
const SHOT_FRAME = "absolute overflow-hidden rounded-xl border border-border bg-surface-card";
const ICON_DISC = "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildSeoPageMetadata(locale, { namespace: "seo.join_instagram", path: JOIN_INSTAGRAM_PATH });
}

/** The same mark /join puts on its clip: the shop in the pictures is a sample, its name and badge included. */
function SampleTag({ label, place }) {
  return (
    <span aria-hidden="true" data-testid="join-sample-label" className={`absolute ${place} rounded-full border border-border bg-surface-card px-2.5 py-0.5 text-xs font-medium text-text`}>
      {label}
    </span>
  );
}

/** The page's picture: the sample shop, with the map it is found on behind it. */
function HeroShots({ alt }) {
  return (
    <div className="relative mx-auto aspect-[10/9] w-full max-w-md overflow-hidden rounded-xl bg-background-alt lg:max-w-none" data-testid="join-instagram-picture">
      <div className={`${SHOT_FRAME} end-[6%] top-[30%] aspect-[39/60] w-[42%]`}>
        <Image src={MAP_SHOT} alt="" fill sizes="(min-width: 1024px) 190px, 42vw" className="object-cover object-top" />
      </div>
      <div className={`${SHOT_FRAME} start-[6%] top-[8%] aspect-[780/870] w-[62%]`}>
        <Image src={SHOP_SHOT} alt={alt} fill priority sizes="(min-width: 1024px) 280px, 62vw" className="object-cover object-top" />
        <SampleTag label={alt} place="top-2 start-2" />
      </div>
    </div>
  );
}

/** One panel of lines. `wide` spans both columns and sets its lines side by side. */
function FitPanel({ testId, title, Icon, lines, wide = false }) {
  return (
    <section className={`rounded-lg border border-border bg-surface-card p-5 sm:p-8 ${wide ? "md:col-span-2" : ""}`} data-testid={testId}>
      <div className={`mb-5 flex items-center gap-3 ${wide ? "" : "md:min-h-16"}`}>
        <span className={ICON_DISC}><Icon size={24} aria-hidden="true" /></span>
        <SectionHeading size="content">{title}</SectionHeading>
      </div>
      <ul className={`grid gap-3 text-text/85 leading-relaxed ${wide ? "md:grid-cols-3 md:gap-8" : ""}`}>
        {lines.map((line) => (
          <li key={line} className="border-t border-border pt-3 text-pretty">{line}</li>
        ))}
      </ul>
    </section>
  );
}

/** The three steps of using both, on the sand band, next to what the link opens: the products and their prices. */
function UsingBoth({ t }) {
  return (
    <section className="bg-background-alt py-10 sm:py-16" data-testid="join-instagram-both">
      <div className={`${WRAP} grid items-center gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-14`}>
        <div>
          <SectionHeading className="mb-6 sm:mb-8">{t("instagram.both_title")}</SectionHeading>
          <ol className="grid gap-4">
            {STEPS.map((step, i) => (
              <li key={step} className="flex items-start gap-4 rounded-lg bg-surface-card p-5 sm:p-6">
                <span aria-hidden="true" className="numeric inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-lg font-bold leading-none text-white">
                  {i + 1}
                </span>
                <span className="leading-relaxed text-text text-pretty">{t(`instagram.both.${step}`)}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="relative mx-auto aspect-[780/1074] w-full max-w-xs overflow-hidden rounded-xl border border-border bg-surface-card lg:max-w-sm">
          <Image src={PRODUCTS_SHOT} alt={t("features.sample_label")} fill sizes="(min-width: 1024px) 384px, 320px" className="object-cover object-top" />
          <SampleTag label={t("features.sample_label")} place="bottom-2 end-2" />
        </div>
      </div>
    </section>
  );
}

/**
 * The price answer: free today first and larger, then what comes later, a
 * sentence to a row. The words stay join.faq.a_cost, only split. On a phone the
 * button comes last; on a desktop it sits under the answer, next to the card.
 */
function Cost({ title, text, linkLabel, children }) {
  const [now, ...later] = text.split(SENTENCE_END);
  return (
    <section className={`${WRAP} grid gap-6 py-10 sm:py-16 lg:grid-cols-[1fr_1.15fr] lg:grid-rows-[auto_1fr] lg:gap-x-14`} data-testid="join-instagram-cost">
      <div>
        <SectionHeading className="mb-3">{title}</SectionHeading>
        <p className="text-lg font-semibold leading-relaxed text-pretty">{now}</p>
      </div>
      <div className="rounded-lg border border-border bg-surface-card p-5 leading-relaxed sm:p-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <ul className="divide-y divide-border text-text/85">
          {later.map((line) => (
            <li key={line} className="py-3 text-pretty first:pt-0">{line}</li>
          ))}
        </ul>
        <Link
          href={PRICING_PATH}
          className="tap-area mt-1 inline-block rounded font-semibold text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {linkLabel}
        </Link>
      </div>
      <div className="lg:col-start-1 lg:row-start-2">{children}</div>
    </section>
  );
}

export default async function JoinInstagramPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "join" });
  const tPricing = await getTranslations({ locale, namespace: "pricing" });
  const pricingValues = await pricingCopyValuesToday();
  return (
    <div className="min-h-svh bg-background text-text">
      <div className={`${WRAP} pt-4 sm:pt-6`}>
        <BackLink href="/join" label={tPricing("page.back_link")} data-testid="join-instagram-back" />
        <header className="grid items-center gap-8 pb-12 pt-6 sm:pb-16 lg:grid-cols-[1.15fr_1fr] lg:gap-14 lg:pt-10">
          <div>
            <PageTitle kind="hero" tone="primary" className="mb-5 text-balance">
              {t("instagram.h1")}
            </PageTitle>
            <p className="max-w-xl text-lg leading-relaxed text-pretty text-text/85">{t("instagram.lead")}</p>
            <div className="mt-7">
              <BusinessCtaLink
                href="/register/producer"
                trackPlacement="join-instagram-hero"
                data-testid="join-instagram-hero-cta"
                className={JOIN_CTA}
              >
                {tPricing("page.cta")}
              </BusinessCtaLink>
              <p className="mt-3 text-sm text-fg-muted">{t("trust_hint")}</p>
            </div>
          </div>
          <HeroShots alt={t("features.sample_label")} />
        </header>
      </div>

      <div className={`${WRAP} pb-10 sm:pb-16`}>
        <JoinCompare rows={PAGE_ROWS} page />
        <p className="mt-5 max-w-2xl text-sm text-fg-muted">{t("instagram.checked")}</p>
      </div>

      <div className={`${WRAP} grid gap-4 pb-10 sm:gap-6 sm:pb-16 md:grid-cols-2`}>
        {FITS.map(({ key, Icon, items }) => (
          <FitPanel
            key={key}
            testId={`join-instagram-${key}`}
            title={t(`instagram.${key}_title`)}
            Icon={Icon}
            lines={items.map((item) => t(`instagram.${key}.${item}`))}
          />
        ))}
        <FitPanel
          wide
          testId="join-instagram-missing"
          title={t("instagram.missing_title")}
          Icon={MinusCircle}
          lines={MISSING.map((item) => t(`instagram.missing.${item}`))}
        />
      </div>

      <UsingBoth t={t} />

      <Cost title={t("faq.q_cost")} text={t("faq.a_cost", pricingValues)} linkLabel={tPricing("link_full")}>
        <BusinessCtaLink
          href="/register/producer"
          trackPlacement="join-instagram"
          data-testid="join-instagram-cta"
          className={JOIN_CTA}
        >
          {tPricing("page.cta")}
        </BusinessCtaLink>
        <p className="mt-3 text-sm text-fg-muted">{t("trust_hint")}</p>
      </Cost>
    </div>
  );
}
