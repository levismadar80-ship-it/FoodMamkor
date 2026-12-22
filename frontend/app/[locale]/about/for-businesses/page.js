// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import {
  Camera,
  BookOpen,
  CaretDown,
  Basket,
  Truck,
  ChatCircleText,
} from "@phosphor-icons/react/ssr";
import { Link } from "@/i18n/navigation";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import FeatureTip from "@/components/join/FeatureTip";
import { guidePath } from "@/lib/owner-guides";
import { GOOGLE_TIMING_SOURCE, splitAfter } from "@/lib/answer-tip";
import { JOIN_TOOLS_PATH } from "@/components/join/JoinBenefits";
import ClosingCtaBand from "@/components/ClosingCtaBand";
import EditorialPhoto from "@/components/EditorialPhoto";
import { brandNameFor } from "@/lib/constants";
import { SITE_URL, serializeJsonLd } from "@/lib/seo";
import { buildAlternates, buildEntityTitle, OG_LOCALE } from "@/lib/i18n-seo";
// MEH-1113: unify inbound routing — the bottom line points business owners at
// the contact form + email instead of an Instagram DM (untracked, no record).
import { CONTACT_EMAIL } from "@/lib/env.client";
import SectionHeading from "@/components/ui/SectionHeading";
import { PRICING_PATH } from "@/lib/pricing";
import { pricingCopyValuesToday } from "@/lib/pricing-today";
import { siteOgImageUrl } from "@/lib/og-site-image";
import PageTitle from "@/components/ui/PageTitle";
import ExternalLink from "@/components/ui/ExternalLink";
import EmailAddress from "@/components/ui/EmailAddress";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-475 PR-C4b/chunk-4: for-businesses FAQ i18n. First production
// pattern for JSON-LD that consumes translation keys via a t() pass.
// FAQPage schema shape unchanged: name + acceptedAnswer.text built from
// the same source keys the visible <details> rendering uses.
// MEH-476 PR 3b2: per-page hreflang via buildAlternates; og:locale per locale.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations("about_business");
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("meta_title"),
    description: t("meta_description"),
    openGraph: {
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      type: "article",
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: [siteOgImageUrl(locale)],
    },
    // MEH-1060 (SEO-10): explicit Twitter card mirroring og (was inheriting the
    // layout's generic site card).
    twitter: {
      card: "summary_large_image",
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      images: [siteOgImageUrl(locale)],
    },
    alternates: buildAlternates("/about/for-businesses", locale),
  };
}

// MEH-1770: FAQ set replaced 8 -> 10 (research-backed; money -> ownership ->
// numbers -> return). The locked copy fixes the Q1..Q10 order, and this array is
// what produces render order, so each category must hold a CONTIGUOUS run of that
// sequence — section order therefore follows the copy, not the previous grouping.
// DO NOT collapse this back to 4 sections. Q10 ("difference") needs its own:
// it lands after Q9, and `trust` — where it belongs by subject — is already spent
// on Q7/Q8, so any 4-section arrangement of this sequence mis-files at least one
// question. `categories.difference` ("ההבדל והאנשים") was approved for exactly
// this slot; the 4 pre-existing headings are unchanged (MEH-579: an unauthorized
// heading change cost a revert PR).
// Sapir 13/12: price, home, branches, license and updates join the categories
// they belong to by subject; the Q1..Q10 order above still holds among the ten,
// and organizers stays last.
const CATEGORIES = [
  {
    key: "money_value",
    items: [
      // MEH-3003 (Sapir, 12/11): every question starts closed — this one
      // used to open on load. Same as /join (MEH-2799).
      { key: "cost" },
      // Sapir 13/12: moved here from /join.
      { key: "price" },
      { key: "revenue_model" },
    ],
  },
  {
    key: "control",
    items: [
      { key: "customer_ownership" },
      { key: "analytics" },
      { key: "repeat_customers" },
      { key: "visibility" },
      // MEH-3869: where customers come from while the site is new.
      { key: "new_site" },
      // Sapir 13/12: moved here from /join.
      { key: "home" },
      { key: "branches" },
    ],
  },
  {
    key: "trust",
    items: [
      { key: "reviews" },
      // Sapir 06/12 + 13/12: without a licence the page goes up without «מאומת».
      { key: "license" },
    ],
  },
  {
    key: "time_effort",
    items: [{ key: "time" }, { key: "updates" }],
  },
  {
    key: "difference",
    // MEH-3000: appended after Q10 (not inserted), so Q1..Q10 keep their order.
    items: [{ key: "difference" }, { key: "organizers" }],
  },
];

const ALL_ITEM_KEYS = CATEGORIES.flatMap((c) => c.items.map((i) => i.key));

function buildFaqJsonLd(t, pricingValues) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    "@id": `${SITE_URL}/about/for-businesses#faq`,
    mainEntity: ALL_ITEM_KEYS.map((k) => ({
      "@type": "Question",
      name: t(`faq.${k}.q`),
      acceptedAnswer: {
        "@type": "Answer",
        text: t(`faq.${k}.a`, pricingValues).replace(/\*\*/g, ""),
      },
    })),
  };
}

function renderInline(text, keyBase) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={`${keyBase}-${i}`}>{part.slice(2, -2)}</strong>;
    }
    return <span key={`${keyBase}-${i}`}>{part}</span>;
  });
}

// `tip` (MEH-4459): a «?» after the answer's last sentence, or right after
// `tipAfter` when that phrase is in the answer.
function renderAnswer(text, tip = null, tipAfter = "") {
  const paragraphs = text.split("\n\n");
  const anchored = paragraphs.findIndex((para) => splitAfter(para, tipAfter));
  return paragraphs.map((para, i) => {
    const last = i === paragraphs.length - 1;
    const split = i === anchored ? splitAfter(para, tipAfter) : null;
    return (
      <p key={i} className={last ? "relative" : "mb-3 relative"}>
        {split ? (
          <>
            {renderInline(split[0], `p${i}a`)}
            {tip}
            {renderInline(split[1], `p${i}b`)}
          </>
        ) : (
          renderInline(para, `p${i}`)
        )}
        {last && anchored < 0 ? tip : null}
      </p>
    );
  });
}

// MEH-476 PR 3b2: async + setRequestLocale + getTranslations enables ● SSG.
export default async function FaqForBusinessesPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "about_business" });
  const tNav = await getTranslations({ locale, namespace: "nav" });
  const tJoin = await getTranslations({ locale, namespace: "join" });
  const tPricing = await getTranslations({ locale, namespace: "pricing" });
  const tWhatsThis = await getTranslations({ locale, namespace: "whats_this" });
  const tA11y = await getTranslations({ locale, namespace: "a11y" });
  const pricingValues = await pricingCopyValuesToday();
  const jsonLd = buildFaqJsonLd(t, pricingValues);
  return (
    <>
    <section className="min-h-svh bg-background text-text">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
      />
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <header className="mb-10 sm:mb-14">
          <p className="text-xs sm:text-sm mb-3 text-fg-muted">
            {t("eyebrow")}
          </p>
          <PageTitle kind="page" tone="primary" className="mb-4">
            {t("heading")}
          </PageTitle>
          {/* MEH-923: surface the existing footer register CTA here in the header,
              above the FAQ, so the primary action isn't gated behind 8 accordion
              items. No new he.json key (MEH-840 freeze); next-intl Link +
              focus-ring (IMP-21). MEH-2824: the matching footer CTA this note
              used to point at is gone — the page now ends on the shared
              closing band, whose button is «מצטרפים» (join.cta), so the two
              join links here carry different labels on purpose. */}
          {/* MEH-1489: auth-state-aware CTA (producer -> dashboard, admin -> hidden). */}
          <BusinessCtaLink
            href="/register/producer"
            className="inline-flex items-center gap-2 font-medium transition hover:opacity-90 bg-primary text-white rounded-sm px-6 py-3 focus-ring"
          >
            {t("cta")}
          </BusinessCtaLink>
        </header>

        {/* MEH-2597: a packed order, between the header CTA and the questions. */}
        <EditorialPhoto
          src="https://res.cloudinary.com/dfzpscjks/image/upload/v1781214835/register/hero-box-produce.jpg"
          testId="for-businesses-photo"
          className="mb-10 sm:mb-14"
        />

        <div className="flex flex-col gap-10 sm:gap-12">
          {CATEGORIES.map((cat) => (
            <section key={cat.key}>
              <h2 className="font-headline-md mb-4 text-primary text-xl font-bold">
                {t(`categories.${cat.key}`)}
              </h2>
              <ul className="flex flex-col gap-3">
                {cat.items.map((item) => (
                  <li key={item.key}>
                    <details
                      className="group rounded-lg border border-border bg-surface transition-colors"
                    >
                      <summary className="cursor-pointer list-none flex items-start justify-between gap-4 px-5 py-4 font-headline-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg text-text text-lg font-semibold">
                        <span>{t(`faq.${item.key}.q`)}</span>
                        <CaretDown
                          aria-hidden="true"
                          size={20}
                          weight="bold"
                          className="shrink-0 mt-1 transition-transform group-open:rotate-180 text-primary"
                        />
                      </summary>
                      <div className="px-5 pb-5 pt-1 text-base leading-relaxed text-text/90">
                        {/* MEH-3166: price numbers come from lib/pricing.js; the
                            cost answer links to the full price list. */}
                        {renderAnswer(
                          t(`faq.${item.key}.a`, pricingValues),
                          item.key === "visibility" ? (
                            <FeatureTip label={tWhatsThis("trigger")} text={t("faq.google_how")}
                            source={{ href: GOOGLE_TIMING_SOURCE, label: t("faq.google_how_source"), newWindow: tA11y("new_window") }}
                          />
                          ) : item.key === "new_site" ? (
                            <FeatureTip label={tWhatsThis("trigger")} text={t("faq.chatgpt_how")} source={{ href: `${guidePath("self-check")}#what-we-do`, label: t("faq.chatgpt_how_link") }} />
                          ) : null,
                          item.key === "new_site" ? t("faq.chatgpt_tip_after") : "",
                        )}
                        {item.key === "new_site" && (
                          <p className="mt-3">
                            <Link
                              href={JOIN_TOOLS_PATH}
                              className="font-semibold text-primary underline underline-offset-2 hover:no-underline rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                              data-testid="for-businesses-tools-link"
                            >
                              {tPricing("page.tools_link")}
                            </Link>
                          </p>
                        )}
                        {item.key === "cost" && (
                          <p className="mt-3">
                            <Link
                              href={PRICING_PATH}
                              className="tap-area font-semibold text-primary underline underline-offset-2 hover:no-underline rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                              data-testid="for-businesses-pricing-link"
                            >
                              {tPricing("link_full")}
                            </Link>
                          </p>
                        )}
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        {/* MEH-1074 Wave 3: "sample perfect listing" showcase — annotated
            anatomy of a complete profile, clearly labeled as an example
            (no live-profile link on purpose: MEH-409 swaps the demo for a
            real business after first-10, and a hardcoded slug would rot). */}
        <section
          aria-labelledby="showcase-heading"
          data-testid="about-business-showcase"
          className="mt-14 sm:mt-16"
        >
          <div className="flex items-center gap-3 mb-4">
            <SectionHeading
              id="showcase-heading"
              size="content" className="text-primary"
            >
              {t("showcase.heading")}
            </SectionHeading>
            <span className="shrink-0 rounded-full border border-accent/50 bg-accent/10 px-3 py-0.5 text-xs font-semibold text-primary-dark">
              {t("showcase.label")}
            </span>
          </div>
          <p className="text-base leading-relaxed text-text/90 mb-6">
            {t("showcase.intro")}
          </p>
          <figure className="rounded-lg border border-border bg-surface p-6 sm:p-7">
            <figcaption className="mb-5">
              <p className="font-headline-md text-lg font-bold text-text">
                {t("showcase.example_name")}{" "}
                <span className="ms-1 align-middle rounded-full bg-surface px-2 py-0.5 text-2xs font-semibold text-fg-muted">
                  {t("showcase.label")}
                </span>
              </p>
              <p className="text-sm text-fg-muted">
                {t("showcase.example_tagline")}
              </p>
            </figcaption>
            <ul className="grid gap-4 sm:grid-cols-2">
              {/** @type {Array<[string, import("@phosphor-icons/react").Icon]>} */ ([
                ["photos", Camera],
                ["story", BookOpen],
                // MEH-1285 legal-gated: restore after lawyer decision on
                // two-tier model (brief Q2.2). he/en keys kept intact.
                ["products", Basket],
                ["delivery", Truck],
                ["reviews", ChatCircleText],
              ]).map(([key, Icon]) => (
                <li key={key} className="flex items-start gap-3">
                  <Icon
                    size={24}
                    weight="regular"
                    className="mt-0.5 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-base font-semibold text-text">
                      {t(`showcase.items.${key}.title`)}
                    </p>
                    <p className="text-sm leading-relaxed text-text/80">
                      {t(`showcase.items.${key}.desc`)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mt-6 border-t border-border pt-4 text-sm text-fg-muted">
              {t("showcase.nudge")}
            </p>
          </figure>
        </section>

        {/* MEH-1284: surface the /about/for-businesses/guides index (MEH-539,
            3 guides) — previously reachable only from onboarding emails. */}
        <p className="mt-10 sm:mt-12 text-base">
          <Link
            href="/about/for-businesses/guides"
            className="tap-area inline-flex items-center gap-1 underline text-primary focus-ring rounded-sm"
          >
            {t("guides_link")}
            <span aria-hidden="true">←</span>
          </Link>
        </p>

        <footer className="mt-14 sm:mt-16 border-t border-border pt-8">
          {/* MEH-1113: Instagram-DM routing replaced with the form + visible email
              (every inbound path → ContactMessage + notification). Neutral-plural
              voice per ADR-024. Site-wide footer Instagram link is untouched. */}
          <p className="text-base mb-4 text-text/90">
            {t("footer_questions_prefix")}{" "}
            <Link
              href="/contact?topic=business"
              className="underline text-primary"
            >
              {t("footer_form_link")}
            </Link>{" "}
            {t("footer_or_email")}{" "}
            <ExternalLink
              href={`mailto:${CONTACT_EMAIL}`}
              className="underline text-primary"
              dir="ltr"
            >
              <EmailAddress email={CONTACT_EMAIL} />
            </ExternalLink>
          </p>
          {/* MEH-2824: the green «הוסיפו את העסק שלכם» button that sat here is
              gone — the closing band below carries the page's one join button
              (Sapir 08/11, decision 3). The questions line stays above it. */}
        </footer>
      </div>
    </section>
    {/* MEH-2824: the shared full-green closing band, last before the site
        footer. Title reuses the approved home heading KEY (not a copy), button
        «מצטרפים» like /join, no body (Sapir 08/11, decision 3). */}
    <ClosingCtaBand
      data-testid="for-businesses-closing"
      title={tNav("business_question")}
      ctaHref="/register/producer"
      ctaLabel={tJoin("cta")}
    />
    </>
  );
}
