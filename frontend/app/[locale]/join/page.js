// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { ArrowLeft, ArrowRight, CaretDown, ListChecks, PencilSimple } from "@phosphor-icons/react/ssr";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import ClosingCtaBand from "@/components/ClosingCtaBand";
import EditorialPhoto from "@/components/EditorialPhoto";
import FeatureTip from "@/components/join/FeatureTip";
import { guidePath } from "@/lib/owner-guides";
import { GOOGLE_TIMING_SOURCE, splitAfter } from "@/lib/answer-tip";
import JoinBenefits, { JOIN_TOOLS_PATH } from "@/components/join/JoinBenefits";
import JoinStickyBar from "@/components/join/JoinStickyBar";
import JoinTypeLinks from "@/components/join/JoinTypeLinks";
import JoinViewBeacon from "@/components/join/JoinViewBeacon";
import JoinCompare from "@/components/join/JoinCompare";
import JoinLiveDemo from "@/components/join/JoinLiveDemo";
import RecentBusinesses from "@/components/join/RecentBusinesses";
import SectionHeading from "@/components/ui/SectionHeading";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";
import { PRICING_PATH, pricingCopyValues } from "@/lib/pricing";
import PageTitle from "@/components/ui/PageTitle";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * /join — producer recruitment landing (MEH-995; rebuilt to the approved
 * 07/11 design in MEH-2799).
 *
 * Purpose:  The canonical door for recruiting business owners. Order (SPEC §1):
 *           hero → photo → three benefits (MEH-4024; the full tool list moved to
 *           /join/tools) → draft card → page video → four steps → what to
 *           prepare → FAQ → closing band (full brand
 *           green, meets the footer). A sticky «מצטרפים» bar covers the middle,
 *           and only the middle — never two «מצטרפים» on screen at once.
 * Does NOT: own the tool list (lib/business-features.js does — JoinFeatures
 *           renders it on /join/tools), mention premium/fees outside the FAQ (the price
 *           answer lives there, Etsy pattern), or carry a testimonial — the
 *           placeholder slot was removed in MEH-2799; real social proof gets
 *           its own card when it exists (COPY_BANK §8).
 * Related:  components/join/JoinFeatures.jsx · components/join/JoinStickyBar.jsx ·
 *           docs/COPY_BANK.md § /join v2 (the strings) · docs/BRAND.md §6 (the
 *           pattern row) · RegisterPreflight.jsx (sister surface, MEH-994; removed in MEH-3656).
 * History:  MEH-995 (creation) · MEH-2564 (step badges) · MEH-2597 (photo) ·
 *           MEH-2799 (v2 rebuild) · MEH-4024 (shortened: benefits, no signup video) ·
 *           MEH-4574 (Instagram / WhatsApp vs a page here, under the benefits) ·
 *           MEH-4619 (newest businesses under the photo, a live product card
 *           before the video; the page now reads the API, revalidated hourly).
 *
 * Media: same-origin files under /images/join/ (CSP default-src 'self',
 * next.config.js:82 — no header change). Both videos are click-to-play with
 * the browser's own controls and preload="none", so the page loads posters only.
 */

const MEDIA_DIR = "/images/join";
const VIDEO_WIDTH = 1080;
const VIDEO_HEIGHT = 1350;

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildSeoPageMetadata(locale, { namespace: "seo.join", path: "/join" });
}

// MEH-995 drew these as 5xl gold Cormorant "01–04", louder than the step
// titles. MEH-2564 keeps the numbers (this IS an ordered process) but as a
// small green timeline badge in the body font, below the title in weight.
function StepNumeral({ children }) {
  return (
    <div
      data-testid="join-step-numeral"
      className="numeric inline-flex items-center justify-center w-9 h-9 rounded-full bg-primary/10 text-primary font-bold text-base leading-none mb-3"
    >
      {children}
    </div>
  );
}

/** A click-to-play portrait video (4:5) with the «עסק לדוגמה» corner label. */
function JoinVideo({ name, ariaLabel, sampleLabel, testId }) {
  return (
    <div
      className="relative mx-auto aspect-[4/5] w-full max-w-[360px] overflow-hidden rounded-md border border-border bg-border"
      data-testid={testId}
    >
      <video
        className="h-full w-full object-cover"
        src={`${MEDIA_DIR}/${name}.mp4`}
        poster={`${MEDIA_DIR}/${name}-poster.jpg`}
        width={VIDEO_WIDTH}
        height={VIDEO_HEIGHT}
        aria-label={ariaLabel}
        controls
        playsInline
        preload="none"
      />
      <span
        data-testid="join-sample-label"
        className="pointer-events-none absolute top-2 start-2 rounded-sm bg-background/90 px-2 py-0.5 text-2xs font-medium text-fg-muted"
      >
        {sampleLabel}
      </span>
    </div>
  );
}

const LINK_CLASS =
  "tap-area inline-flex items-center gap-2 text-primary font-semibold hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const CARD_CLASS = "bg-background border border-primary/20 rounded-md px-5 py-4";
// MEH-2841 (Sapir, 08/11): cost and price lead, because they are the two
// questions that stop a registration. (The price promise itself changed
// with ADR-042 — MEH-3166; a_cost now takes its numbers from lib/pricing.js.) Then discovery, then the «one more place to
// update» objection that keeps coming back in Topaz's calls.
// Sapir, 08/12: «does it connect to my site?» right after «updates»,
// the same objection from a business that already sells online.
// MEH-3869 (Sapir, 25/11): «will it bring me customers?» stops a registration
// the way cost does, so it sits right after the two money questions.
// Sapir 13/12 («מאשרת הכל»): the questions that stop a signup, money first and
// the exit question near it (Wolt). price, updates, home, branches and revenue
// moved to the full FAQ, which «לכל השאלות» links to.
const FAQ_KEYS = ["cost", "license", "no_time", "integrations", "new_site", "orders", "customers", "leave", "google"];
// MEH-3869: a question whose copy is the same word for word on the full FAQ
// (/about/for-businesses) is read from there, so the text has one owner
// (messages-hygiene-guard fails on a value held by two keys).
const SHARED_FAQ = new Set(["new_site", "license"]);
// MEH-2799 (Sapir, 07/11): the site's FAQ pattern — a <details> accordion
// (/about/for-businesses/page.js:183) — with EVERY question closed on load.
// That page used to open its cost question; since MEH-3003 both are all-closed.
const FAQ_OPEN = new Set();
// MEH-4459 (Sapir 08/12): answers that end with the link to the full tool list.
const FAQ_TOOLS_LINK = new Set(["google", "new_site"]);
function withTip(text, anchor, tip) {
  const split = splitAfter(text, anchor);
  return split ? (
    <>
      {split[0]}
      {tip}
      {split[1]}
    </>
  ) : (
    text
  );
}

export default async function JoinPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "join" });
  const tPricing = await getTranslations({ locale, namespace: "pricing" });
  const tFullFaq = await getTranslations({ locale, namespace: "about_business.faq" });
  const tWhatsThis = await getTranslations({ locale, namespace: "whats_this" });
  const tA11y = await getTranslations({ locale, namespace: "a11y" });
  const faqQ = (key) => (SHARED_FAQ.has(key) ? tFullFaq(`${key}.q`) : t(`faq.q_${key}`));
  const pricingValues = pricingCopyValues();
  const sample = t("features.sample_label");

  const steps = ["1", "2", "3", "4"].map((n) => ({
    numeral: n,
    title: t(`how.step${n}_title`),
    text: t(`how.step${n}_text`),
  }));

  return (
    <div className="min-h-svh bg-background text-text">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-12 sm:pt-16">
        {/* ── Hero (unchanged copy; MEH-2799 adds only the marker the sticky bar observes) ── */}
        <header className="text-center mb-8 sm:mb-10" data-testid="join-hero">
          <p className="text-sm font-medium text-accent mb-3">{t("eyebrow")}</p>
          <PageTitle kind="hero" tone="primary" className="mb-5">
            {t("h1")}
          </PageTitle>
          <p className="text-text/85 leading-relaxed max-w-xl mx-auto mb-8">{t("subhead")}</p>
          {/* MEH-1489: auth-state-aware — producer sees a dashboard link,
              admin sees nothing; guest keeps the join-cta testid. */}
          <span data-join-hero-cta className="inline-block">
            <BusinessCtaLink
              href="/register/producer"
              trackPlacement="join-hero"
              data-testid="join-cta"
              // Design pass 09/12 (Sapir: «את הכפתור אפשר לשפר»): the house
              // pill (ui/Button's primary look: buttonLook() lives in a client
              // module, so this server page spells the same classes), taller
              // and wider than the old rounded-lg box, with a forward arrow.
              className="inline-flex items-center justify-center gap-2 rounded-full min-h-[52px] min-w-[200px] px-10 text-lg font-semibold bg-action-primary hover:bg-action-primary-hover active:bg-action-primary-hover text-white border border-transparent transition-colors duration-fast ease-quart focus-ring"
            >
              {t("cta")}
              {/* MEH-938: ArrowRight + rtl:rotate-180 = reading-forward in both locales */}
              <ArrowRight size={20} weight="bold" aria-hidden="true" className="rtl:rotate-180" />
            </BusinessCtaLink>
          </span>
          {/* MEH-4590 (Sapir 22/12): one link to the signup opener, where the
              draft request is one way of four (site, menu, Wolt, draft). */}
          <BusinessCtaLink
            href="/register/producer?import=1"
            hideForProducer
            data-testid="join-hero-import-cta"
            className="mx-auto mt-1 flex w-fit min-h-touch items-center justify-center gap-1 rounded-md px-2 text-sm font-semibold text-primary focus-ring"
          >
            <span className="underline underline-offset-4">{t("import_cta")}</span>
            <ArrowRight size={14} className="shrink-0 rtl:rotate-180" aria-hidden="true" />
          </BusinessCtaLink>
          <p className="text-sm text-fg-muted mt-3">{t("trust_hint")}</p>
        </header>

        {/* MEH-2597: a person at work, under the CTA so the CTA stays in the
            first screen at 375. Swap for a Wave 1 business photo when one lands. */}
        <EditorialPhoto
          src="https://res.cloudinary.com/dfzpscjks/image/upload/v1781201314/login/hero-produce-crate.jpg"
          testId="join-photo"
          // MEH-2233: on a phone this photo is the page's LCP (3.8s on
          // staging 20/11 while it waited as a lazy image); it is in the
          // first screen, so it loads with the page.
          priority
          className="mb-10 sm:mb-14"
        />

        {/* MEH-4619: the newest businesses, each a link to its live page (proof the site is alive). */}
        <RecentBusinesses />

        {/* ── What you get: three benefits + a link to the full tool list on
               /join/tools (MEH-4024 — the list used to sit here, 1,587px at 390). ── */}
        <JoinBenefits />

        {/* MEH-4574: «I already have Instagram» — what a page here adds, row by row. */}
        <JoinCompare />

        {/* ── Draft card: "no time for forms? we'll draft it" ── */}
        <section className="mb-14 sm:mb-20" data-testid="join-draft">
          <div className={CARD_CLASS}>
            <p className="font-medium text-text flex items-center gap-2 mb-2">
              <PencilSimple size={20} className="text-primary shrink-0" aria-hidden="true" />
              {t("draft.title")}
            </p>
            <p className="text-text/85 leading-relaxed mb-3">{t("draft.body")}</p>
            {/* Sapir 07/12: the request lands in the admin outreach list as
                «ביקשו עמוד» (it used to go to the general contact page). */}
            <Link href={{ pathname: "/recommend", query: { mine: "1" } }} className={LINK_CLASS} data-testid="join-draft-cta">
              {t("draft.cta_own")}
              <ArrowLeft size={16} aria-hidden="true" />
            </Link>
          </div>
        </section>

        {/* MEH-4619: a real product card she can tap, before the video of a whole page. */}
        <JoinLiveDemo />

        {/* ── One page video, click-to-play (MEH-2310's /join half) ── */}
        <section className="mb-14 sm:mb-20 text-center" data-testid="join-video">
          <p className="text-sm font-medium text-fg-muted mb-2">{t("video.eyebrow")}</p>
          <SectionHeading className="mb-6">
            {t("video.heading")}
          </SectionHeading>
          <JoinVideo name="video-page" ariaLabel={t("video.aria")} sampleLabel={sample} testId="join-page-video" />
        </section>
        {/* ── How it works — 4 numbered spreads (MEH-4024: the signup video left) ── */}
        <section className="mb-14 sm:mb-20" data-testid="join-how">
          <p className="text-sm font-medium text-fg-muted text-center mb-2">{t("how.eyebrow")}</p>
          <SectionHeading className="text-center mb-10">
            {t("how.heading")}
          </SectionHeading>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-10">
            {steps.map((step) => (
              <div key={step.numeral}>
                <StepNumeral>{step.numeral}</StepNumeral>
                <h3 className="font-headline-md text-xl font-bold mb-2">{step.title}</h3>
                <p className="text-text/85 leading-relaxed">{step.text}</p>
              </div>
            ))}
          </div>
          <p className="mt-8 text-center">
            <Link href="/about/process" className={LINK_CLASS}>
              {t("how.process_link")}
              <ArrowLeft size={16} aria-hidden="true" />
            </Link>
          </p>
        </section>

        {/* ── What to prepare — mirrors the MEH-994 pre-flight checklist ── */}
        <section className="mb-14 sm:mb-20" data-testid="join-prepare">
          <div className={CARD_CLASS}>
            <p className="font-medium text-text flex items-center gap-2 mb-3">
              <ListChecks size={20} className="text-primary shrink-0" aria-hidden="true" />
              {t("prepare.title")}
            </p>
            <ul className="space-y-2 text-text list-disc ps-5">
              <li>{t("prepare.item_story")}</li>
              <li>{t("prepare.item_photos")}</li>
              <li>{t("prepare.item_license")}</li>
            </ul>
          </div>
        </section>

        {/* ── FAQ — the price answer lives here (Etsy pattern), not in the
               hero. Since MEH-3166 a_cost follows ADR-042 and links to /join/pricing. ── */}
        <section className="pb-14 sm:pb-20" data-testid="join-faq">
          <p className="text-sm font-medium text-fg-muted text-center mb-2">{t("faq.eyebrow")}</p>
          <SectionHeading className="text-center mb-8">
            {t("faq.heading")}
          </SectionHeading>
          <div className="flex flex-col gap-3">
            {FAQ_KEYS.map((key) => (
              // REUSES: app/[locale]/about/for-businesses/page.js:183 — native
              // <details>: keyboard + screen reader + no-JS for free.
              <details
                key={key}
                data-testid="join-faq-item"
                open={FAQ_OPEN.has(key) || undefined}
                className="group rounded-lg border border-border bg-surface-card"
              >
                <summary className="flex cursor-pointer list-none items-start justify-between gap-4 rounded-lg px-5 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                  <h3 className="font-headline-md text-lg font-bold text-text">{faqQ(key)}</h3>
                  <CaretDown
                    aria-hidden="true"
                    size={20}
                    className="mt-1 shrink-0 text-primary transition-transform motion-reduce:transition-none group-open:rotate-180"
                  />
                </summary>
                {/* MEH-3166: the cost answer takes its numbers from lib/pricing.js
                    and is the one place on /join that links to the price list. */}
                <p className="relative px-5 pb-5 pt-0 leading-relaxed text-text/85 whitespace-pre-line">
                  {key === "google"
                    ? // MEH-4459: the «?» sits right after the sentence it explains.
                      t.rich("faq.a_google", {
                        tip: () => (
                          <FeatureTip label={tWhatsThis("trigger")} text={tFullFaq("google_how")}
                            source={{ href: GOOGLE_TIMING_SOURCE, label: tFullFaq("google_how_source"), newWindow: tA11y("new_window") }}
                          />
                        ),
                      })
                    : key === "new_site"
                      ? // MEH-4459: the «?» on «ChatGPT» says what we do so it can find the page.
                        withTip(
                          tFullFaq("new_site.a"),
                          tFullFaq("chatgpt_tip_after"),
                          <FeatureTip label={tWhatsThis("trigger")} text={tFullFaq("chatgpt_how")} source={{ href: `${guidePath("self-check")}#what-we-do`, label: tFullFaq("chatgpt_how_link") }} />,
                        )
                      : SHARED_FAQ.has(key)
                        ? tFullFaq(`${key}.a`)
                        : t(`faq.a_${key}`, pricingValues)}
                  {FAQ_TOOLS_LINK.has(key) && (
                    <>
                      {" "}
                      <Link href={JOIN_TOOLS_PATH} className={LINK_CLASS} data-testid={`join-faq-tools-${key}`}>
                        {tPricing("page.tools_link")}
                      </Link>
                    </>
                  )}
                  {key === "cost" && (
                    <>
                      {" "}
                      <Link href={PRICING_PATH} className={LINK_CLASS} data-testid="join-pricing-link">
                        {tPricing("link_full")}
                      </Link>
                    </>
                  )}
                </p>
              </details>
            ))}
          </div>
          <p className="mt-8 text-center">
            <Link href="/about/for-businesses" className={LINK_CLASS}>
              {t("faq.all_link")}
              <ArrowLeft size={16} aria-hidden="true" />
            </Link>
          </p>
        </section>
        {/* MEH-4619: the six /join/for/<type> pages */}
        <JoinTypeLinks />
      </div>

      {/* ── Closing band: full brand green, runs into the footer (MEH-2487 marker) ── */}
      <ClosingCtaBand
        data-testid="join-closing"
        data-join-closing
        title={t("closing.heading")}
        body={t("closing.line")}
        ctaHref="/register/producer"
        ctaLabel={t("cta")}
        ctaPlacement="join-closing"
        ctaTestId="join-closing-cta"
        meta={t("meta_line")}
        contact
      />

      <JoinStickyBar />
      <JoinViewBeacon />
    </div>
  );
}
