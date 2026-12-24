// @ts-check
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { ArrowRight, CaretDown } from "@phosphor-icons/react/ssr";
import BusinessCtaLink from "@/components/BusinessCtaLink";
import ClosingCtaBand from "@/components/ClosingCtaBand";
import EditorialPhoto from "@/components/EditorialPhoto";
import JoinBenefits from "@/components/join/JoinBenefits";
import JoinStickyBar from "@/components/join/JoinStickyBar";
import OwnerLoginLink from "@/components/join/OwnerLoginLink";
import JoinTypeLinks from "@/components/join/JoinTypeLinks";
import JoinViewBeacon from "@/components/join/JoinViewBeacon";
import JoinCompare, { SHORT_ROWS } from "@/components/join/JoinCompare";
import MoreDetails from "@/components/join/MoreDetails";
import RecentBusinesses from "@/components/join/RecentBusinesses";
import SectionHeading from "@/components/ui/SectionHeading";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";
import { PRICING_PATH } from "@/lib/pricing";
import { pricingCopyValuesToday } from "@/lib/pricing-today";
import PageTitle from "@/components/ui/PageTitle";
import { JOIN_CTA } from "@/components/join/join-cta";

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
 *           /join/tools) → page video → four steps (step 1 holds «what to
 *           prepare», closed) → FAQ, which opens with the comparison (3 rows) and
 *           the draft offer as closed rows → closing band (full brand green,
 *           meets the footer). A sticky «מצטרפים» bar covers the middle,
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
 *           before the video; the page now reads the API, revalidated hourly) ·
 *           MEH-4619 22/12 (Sapir «לקצר ולאחד»: 9.4 phone screens → 6.8;
 *           the live card left, the compare block shows 3 rows, «what to
 *           prepare» sits in step 1, the FAQ keeps 5 questions; the length
 *           budget is e2e/flows/77-join-length.spec.ts) ·
 *           MEH-4619 23/12 (a link to the real pages under the sample video) ·
 *           MEH-4024 23/12 (Sapir chose the shorter pages from a mockup: the
 *           comparison, the draft offer and «what to prepare» open with a tap;
 *           no sentence was removed) · MEH-4467 24/12 (a new page video,
 *           screens only: the old one promised «בלי עמלות על הזמנות», and no
 *           test reads the words inside a video).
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
// small green timeline badge in the body font, on the title's line.
function StepNumeral({ children }) {
  return (
    <div
      data-testid="join-step-numeral"
      className="numeric inline-flex items-center justify-center w-9 h-9 rounded-full bg-primary/10 text-primary font-bold text-base leading-none shrink-0"
    >
      {children}
    </div>
  );
}

/** A click-to-play portrait video (4:5) with the «עסק לדוגמה» corner label. */
function JoinVideo({ name, ariaLabel, sampleLabel, testId }) {
  return (
    <div
      className="relative mx-auto aspect-[4/5] w-full max-w-[240px] sm:max-w-[360px] overflow-hidden rounded-md border border-border bg-border"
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

/**
 * One closed row of the FAQ list. Native <details>: keyboard, screen reader and
 * no-JS for free. REUSES: app/[locale]/about/for-businesses/page.js:183
 * @param {{ title: string, testId: string, open?: boolean, children: import("react").ReactNode }} props
 */
function JoinFaqRow({ title, testId, open = false, children }) {
  return (
    <details data-testid={testId} open={open || undefined} className="group rounded-lg border border-border bg-surface-card">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-4 rounded-lg px-5 py-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <h3 className="font-headline-md text-lg font-bold text-text">{title}</h3>
        <CaretDown
          aria-hidden="true"
          size={20}
          className="mt-1 shrink-0 text-primary transition-transform motion-reduce:transition-none group-open:rotate-180"
        />
      </summary>
      <div className="px-5 pb-5">{children}</div>
    </details>
  );
}

const LINK_CLASS =
  "tap-area inline-flex items-center gap-2 text-primary font-semibold hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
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
// Sapir 22/12 («לקצר ולאחד», the page was 9.4 phone screens): five questions.
// license and new_site are on the full FAQ word for word; no_time is the draft
// card and the hero's «תכינו לי טיוטה»; google is on the full FAQ.
const FAQ_KEYS = ["cost", "integrations", "orders", "customers", "leave"];
// MEH-2799 (Sapir, 07/11): the site's FAQ pattern — a <details> accordion
// (/about/for-businesses/page.js:183) — with EVERY question closed on load.
// That page used to open its cost question; since MEH-3003 both are all-closed.
const FAQ_OPEN = new Set();

export default async function JoinPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "join" });
  const tPricing = await getTranslations({ locale, namespace: "pricing" });
  // The existing «כבר רשומים? התחברו» of the add-an-event dialog, one key for both.
  const tGate = await getTranslations({ locale, namespace: "events.list.host_gate" });
  const faqQ = (key) => t(`faq.q_${key}`);
  const pricingValues = await pricingCopyValuesToday();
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
              // pill, taller and wider than the old box, with a forward arrow.
              className={JOIN_CTA}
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
            <span className="underline underline-offset-4">{t("import_link")}</span>
            <ArrowRight size={14} className="shrink-0 rtl:rotate-180" aria-hidden="true" />
          </BusinessCtaLink>
          <p className="text-sm text-fg-muted mt-3">{t("trust_hint")}</p>
          <OwnerLoginLink>{tGate("login")}</OwnerLoginLink>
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

        {/* ── One page video, click-to-play (MEH-2310's /join half) ── */}
        <section className="mb-14 sm:mb-20 text-center" data-testid="join-video">
          <p className="text-sm font-medium text-fg-muted mb-2">{t("video.eyebrow")}</p>
          <SectionHeading className="mb-6">
            {t("video.heading")}
          </SectionHeading>
          <JoinVideo name="video-shop" ariaLabel={t("video.aria")} sampleLabel={sample} testId="join-page-video" />
          {/* MEH-4619: the video is a sample business; the list holds the real
              ones. The list and not one business: a fixed link goes stale. */}
          <p className="mt-6">
            <Link href="/producers" className={LINK_CLASS} data-testid="join-real-pages-link">
              {t("video.real_pages_link")}
              <ArrowRight size={16} className="shrink-0 rtl:rotate-180" aria-hidden="true" />
            </Link>
          </p>
        </section>
        {/* ── How it works — 4 numbered spreads (MEH-4024: the signup video left) ── */}
        <section className="mb-14 sm:mb-20" data-testid="join-how">
          <p className="text-sm font-medium text-fg-muted text-center mb-2">{t("how.eyebrow")}</p>
          <SectionHeading className="text-center mb-10">
            {t("how.heading")}
          </SectionHeading>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-10 gap-y-5 sm:gap-y-10">
            {steps.map((step) => (
              <div key={step.numeral}>
                <div className="flex items-center gap-3 mb-1">
                  <StepNumeral>{step.numeral}</StepNumeral>
                  <h3 className="font-headline-md text-xl font-bold">{step.title}</h3>
                </div>
                <p className="ps-12 text-text/85 leading-relaxed">{step.text}</p>
                {/* Sapir 22/12: «what to prepare» is part of signing up, so it
                    sits in step 1 instead of a card of its own. */}
                {step.numeral === "1" && (
                  <MoreDetails label={t("prepare.title")} testId="join-prepare" className="ps-12">
                    <ul className="space-y-1 text-text/85 list-disc ps-5">
                      <li>{t("prepare.item_story")}</li>
                      <li>{t("prepare.item_photos")}</li>
                      <li>{t("prepare.item_license")}</li>
                    </ul>
                  </MoreDetails>
                )}
              </div>
            ))}
          </div>
          <p className="mt-8 text-center">
            <Link href="/about/process" className={LINK_CLASS}>
              {t("how.process_link")}
              <ArrowRight size={16} className="shrink-0 rtl:rotate-180" aria-hidden="true" />
            </Link>
          </p>
        </section>

        {/* ── FAQ — the price answer lives here (Etsy pattern), not in the
               hero. Since MEH-3166 a_cost follows ADR-042 and links to /join/pricing. ── */}
        <section className="pb-14 sm:pb-20" data-testid="join-faq">
          <p className="text-sm font-medium text-fg-muted text-center mb-2">{t("faq.eyebrow")}</p>
          <SectionHeading className="text-center mb-8">
            {t("faq.heading")}
          </SectionHeading>
          <div className="flex flex-col gap-3">
            {/* MEH-4574: «I already have Instagram», what a page here adds, row by row. */}
            <JoinFaqRow title={t("compare.eyebrow")} testId="join-compare-toggle">
              <JoinCompare rows={SHORT_ROWS} embedded />
            </JoinFaqRow>
            {/* "No time for forms?" Sapir 07/12: the request lands in the admin
                outreach list as «ביקשו עמוד», not on the general contact page. */}
            <JoinFaqRow title={t("draft.title")} testId="join-draft">
              <p className="text-text/85 leading-relaxed mb-3">{t("draft.body")}</p>
              <Link href={{ pathname: "/recommend", query: { mine: "1" } }} className={LINK_CLASS} data-testid="join-draft-cta">
                {t("draft.cta_own")}
                <ArrowRight size={16} className="shrink-0 rtl:rotate-180" aria-hidden="true" />
              </Link>
            </JoinFaqRow>
            {FAQ_KEYS.map((key) => (
              <JoinFaqRow key={key} title={faqQ(key)} testId="join-faq-item" open={FAQ_OPEN.has(key)}>
                {/* MEH-3166: the cost answer takes its numbers from lib/pricing.js
                    and is the one place on /join that links to the price list. */}
                <p className="relative leading-relaxed text-text/85 whitespace-pre-line">
                  {t(`faq.a_${key}`, pricingValues)}
                  {key === "cost" && (
                    <>
                      {" "}
                      <Link href={PRICING_PATH} className={LINK_CLASS} data-testid="join-pricing-link">
                        {tPricing("link_full")}
                      </Link>
                    </>
                  )}
                </p>
              </JoinFaqRow>
            ))}
          </div>
          <p className="mt-8 text-center">
            <Link href="/about/for-businesses" className={LINK_CLASS}>
              {t("faq.all_link")}
              <ArrowRight size={16} className="shrink-0 rtl:rotate-180" aria-hidden="true" />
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
