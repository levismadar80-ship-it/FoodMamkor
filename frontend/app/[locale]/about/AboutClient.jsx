// @ts-check
/* eslint-disable max-lines-per-function -- one static page whose sections run in the order the copy reads; splitting it is a refactor of its own */
"use client";

/**
 * AboutClient — consumer /about page.
 * One idea per block, the long versions in closed rows (Sapir 23/12/2026):
 * hero · founder story · comparison table · how we choose, with the badges ·
 * what you can do here · two businesses' photos · FAQ · one closing band.
 * Every string resolves from about.* keys.
 * History: MEH-100 (founder portrait); MEH-135 (S8 Direction D port);
 *          Refs MEH-2827 (halved on a phone, Sapir 23/12/2026).
 */

import { Link } from "@/i18n/navigation";
// MEH-1840: locale-aware Link. next/link is NOT — with localePrefix "as-needed"
// (i18n/routing.js) a plain <Link href="/about/process"> renders that href
// verbatim, so an /en reader clicking it lands on the HEBREW page. Measured on
// /en/about (02/08): href="/about/process", click → /about/process, while
// /en/about/process exists and returns 200. Every OTHER /about/* link in this
// file has the same defect (6 of them, all pre-existing) — NOT fixed here,
// that is its own change; this import exists so MEH-1840 does not add a 7th.
import { Link as LocaleLink } from "@/i18n/navigation";
import Image from "next/image";
import { useState } from "react";
import { ArrowLeft, Check, Minus } from "@phosphor-icons/react";
import DiscoverNearbyLink from "@/components/about/DiscoverNearbyLink";
import { useTranslations } from "next-intl";
import { optimizeCloudinary } from "@/lib/cloudinary";
// MEH-788: gentle scroll-reveal on the content sections (hero excluded — LCP).
import FadeInSection, { REVEAL_PRESET } from "@/components/FadeInSection";
import { COLOR_CLASSES, VerifiedChip } from "@/components/BadgeRow";
import SectionHeading from "@/components/ui/SectionHeading";
import PageTitle from "@/components/ui/PageTitle";
import DisclosureRow from "@/components/ui/DisclosureRow";
import WhatYouCanDo from "@/components/about/WhatYouCanDo";
import { DUO_FRONT, DUO_REAR } from "@/lib/about-duo";
import { buttonLook } from "@/components/ui/Button";

// MEH-1130: the editorial image layer. Raw asset URLs — every transform is
// applied by optimizeCloudinary at the call site, never baked into the string
// (frontend.md, the MEH-2001 rule these lines used to carry).
//
// The founder portrait that stood here is GONE from the page: "face-not-focal"
// is the governing constraint of this layer, and the signature block in the
// story section carries the personal anchor in its place. There is no
// photograph of the founder anywhere on /about any more.
const STORY_IMAGE =
  "https://res.cloudinary.com/dfzpscjks/image/upload/v1781214925/home/feature-produce.jpg";
// 22/12 (Sapir: «אולי נחליף את התמונות לתמונות של בתי עסק»): the duo shows
// two listed businesses' own photos instead of stock, and the caption names
// and links them (lib/about-duo.js).

// Delivered widths. On the c_fill path w_ CAN upscale, so the story photo stays
// below its source width (feature-produce, 3732px, measured via the Admin API).
// The duo has no crop, so it is never upscaled: 900 gets our stored 1200 copy,
// the full width of both photos. The bread entry went with the band it fed
// (MEH-2211).
const STORY_IMAGE_WIDTH = 1040;
const DUO_WIDTH = 900;

// MEH-1112: testimonials section render-gated OFF until real testimonials
// exist (NN/g: real social proof or nothing — no empty-shelf placeholder).
// JSX + i18n keys kept intact for revival; flip to true when content lands.
const SHOW_TESTIMONIALS = false;

// MEH-1336: "איך אנחנו מאמתים" — live since the copy-approval PR (Sapir-approved
// body in he.json/en.json). The #verification anchor is the target of the
// verified-badge popover link (MEH-1334, PR #1936).
const SHOW_VERIFICATION = true;

const VALUES = [{ key: "transparency" }, { key: "proximity" }, { key: "quality" }, { key: "safety" }];
// MEH-841: the three comparison rows (two-column table since 05/11). Order is
// the locked editorial order — do not re-sort.
const COMPARE_STOPS = ["row1", "row2", "row3"];

// MEH-2193: chapter exit. A text link, never a button — the single primary CTA
// stays in Close, and three competing buttons mid-page would flatten that
// hierarchy. Styling and ArrowLeft (LEFT = forward in RTL) are lifted verbatim
// from the verification-process-link established in the MEH-1840 round, so the
// three exits read as one existing pattern rather than a new one.
//
// Defined at MODULE scope, not inside AboutPage. Declaring it in the body gives
// React a brand-new component type on every render of the page, and AboutPage
// re-rendered on every keystroke in the contact form that stood here until
// MEH-2832 (it held form and imgFailed state). Each of
// those re-renders would unmount and remount all three links, throwing away the
// IntersectionObserver registrations next/link uses to prefetch. Caught by the
// CI adversarial reviewer on #3123.
function ExitLink({ href, testId, children, spacing = "mt-8" }) {
  return (
    <LocaleLink
      href={href}
      data-testid={testId}
      className={`${spacing} tap-area inline-flex items-center gap-1 font-body-md font-semibold text-primary-dark hover:text-primary rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
    >
      {children}
      <ArrowLeft size={16} aria-hidden="true" className="ltr:rotate-180" />
    </LocaleLink>
  );
}

/** A row of the «questions» card before the close: the whole row is the link.
 * @param {{ href: string, testId?: string, children: import("react").ReactNode }} props */
function CloseLink({ href, testId, children }) {
  return (
    <li>
      <LocaleLink
        href={href}
        data-testid={testId}
        className="flex items-center justify-between gap-3 min-h-touch py-3 font-body-md font-semibold text-text hover:text-primary rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {children}
        <ArrowLeft size={18} aria-hidden="true" className="shrink-0 text-text-muted ltr:rotate-180" />
      </LocaleLink>
    </li>
  );
}

/**
 * @param {{ updated?: string, faq?: import("react").ReactNode, verifiedLinks?: string[] }} props
 *   updated: the «עודכן» month, from lib/page-dates (MEH-4459).
 *   faq: the shopper FAQ (server HubFaq, MEH-4406), shown before the close.
 *   verifiedLinks: slugs with a verified public listing; all other credits
 *   remain plain text, including when a lookup could not finish.
 */
export default function AboutPage({ updated, faq, verifiedLinks = [] }) {
  /** @param {string} slug @param {any} name */
  const creditName = (slug, name) =>
    verifiedLinks.includes(slug) ? (
      <Link href={`/${slug}`} className="tap-area text-link hover:text-primary rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        {name}
      </Link>
    ) : name;
  const t = useTranslations("about.consumer");
  // MEH-534: cross-link label to the /about/process page (process namespace).
  const tProcess = useTranslations("process");
  // MEH-841: comparison strip ported from home — sibling namespace, not consumer.*
  const tCompare = useTranslations("about.comparison");
  // MEH-2192: honest freshness stamp. Literal month/year from he.json — NOT a
  // build-time date, which would re-stamp on every deploy and signal a review
  // that never happened.
  const tAbout = useTranslations("about");
  // MEH-2827: the real badge labels.
  const tBadgeCopy = useTranslations("badges");
  const tTier = useTranslations("producer.badge");
  const tTrust = useTranslations("trust");
  // MEH-2832: the label of the one contact link (the footer's «צרו קשר»).
  const tNav = useTranslations("nav.footer");
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="relative bg-background">
      {/* ======== 01 — Hero (cream editorial · anchored) ======== */}
      <section className="bg-background pt-9 pb-6 md:py-14 scroll-mt-24">
        <div className="max-w-3xl mx-auto px-4 md:px-12">
          <PageTitle kind="hero" className="max-w-[15ch]">
            {t("hero.heading")}
          </PageTitle>
          <p className="mt-4 font-body-md text-lg md:text-lg text-text/90 leading-relaxed max-w-[46ch]">
            {t("hero.subheading")}
          </p>
          {/* MEH-2634: the page opened with no way out of it. Every other
              /about surface ends in a CTA; the hero itself sent a reader who
              was already convinced back to the nav. Points at /map, the same
              destination as the why-local CTA below. */}
          <DiscoverNearbyLink className="mt-6" testId="about-hero-cta" />
          {/* MEH-2192: dateline. Small muted line, start-aligned like the rest
              of the hero — an E-E-A-T freshness signal a reader can check. */}
          <p
            data-testid="about-updated-at"
            className="mt-4 font-body-md text-sm text-fg-muted"
          >
            {tAbout("updated_at", { date: updated })}
          </p>
        </div>
      </section>

      {/* ======== MEH-2211 — the lede image ========
          MEH-1130 AC1 put this photograph in a SIDE BLEED next to the story
          prose. Sapir's 29/08 review cancelled that: the page opened with two
          openers in a row (a textual hero, then a chapter's opening image), a
          4:5 portrait beside a column that started ~200px below it, and three
          different content widths inside the first screen.

          A lede fixes all three at once — the Natoora our-story pattern:
          heading, then dek, then ONE image, then the prose. It reads as the
          hero's own picture rather than a second beginning, and the story
          below it returns to a single column at the same width as every other
          chapter.

          3:2 from md; a 200px band on a phone (Sapir 23/12/2026), so the
          story starts on the first screen after it. The container matches
          the chapters below it (max-w-3xl), so the image's edges line up with the text. */}
      <section className="bg-background md:pb-14 scroll-mt-24">
        <div className="max-w-3xl mx-auto px-4 md:px-12">
          <figure data-testid="about-lede-figure" className="m-0 -mx-4 md:mx-0">
            <div
              data-testid="about-lede-image-box"
              className="relative w-full h-[200px] md:h-auto md:aspect-[3/2] md:max-h-[460px] overflow-hidden rounded-none md:rounded-xl bg-background-alt"
            >
              {imgFailed ? null : (
                <Image
                  src={optimizeCloudinary(STORY_IMAGE, {
                    aspectRatio: "3:2",
                    width: STORY_IMAGE_WIDTH,
                  })}
                  alt={tAbout("img.story_alt")}
                  fill
                  // 672, not 768: the container is max-w-3xl (768) minus
                  // md:px-12 on both sides (96), so 768 fetches a ~14% wider
                  // source than any pixel that gets painted. Measured, not
                  // derived — getBoundingClientRect on this box reports
                  // w=672.0 at 1440.
                  sizes="(min-width: 768px) 672px, 100vw"
                  className="object-cover"
                  // priority, and the side-bleed image it replaces was
                  // correctly NOT priority. Moving the photograph up to the
                  // lede moved it above the fold, which makes it the LCP
                  // candidate, and lazy-loading the LCP element delays the
                  // paint it defines. Measured in the self-QA run rather than
                  // eyeballed: the lede's top edge is 319.5px at 375x812 and
                  // 382.7px at 1440x900 — inside the initial viewport at both.
                  priority
                  onError={() => setImgFailed(true)}
                />
              )}
            </div>
          </figure>
        </div>
      </section>

      {/* ======== The founder's story ========
          Three paragraphs carry it; the rest, word for word, is in the closed
          row under the signature (Sapir 23/12/2026). There is no photograph of
          the founder on this page (MEH-1130, «face-not-focal»). */}
      <FadeInSection as="section" {...REVEAL_PRESET} className="bg-background pt-8 pb-4 md:py-14 scroll-mt-24">
        <div className="read-lines max-w-3xl mx-auto px-4 md:px-12 font-body-md text-base md:text-lg text-text/90 leading-relaxed space-y-3.5 md:space-y-5">
          <SectionHeading size="content" data-testid="about-story-h2" className="leading-tight">
            {t("story.greeting")}
          </SectionHeading>
          <p>{t("story.p1")}</p>
          <p className="font-semibold text-text">{t("story.p3")}</p>
          <p>{t("story.p5")}</p>
          <p data-testid="about-signature" className="text-fg-muted">
            <span className="font-semibold text-primary">{tAbout("signature.name")}</span> · {tAbout("signature.role")}
          </p>
          <DisclosureRow look="inline" testId="about-story-full" label={t("story.full")}>
            <div className="space-y-3">
              <p>{t("story.p2")}</p>
              <p>{t("story.p4")}</p>
              <p>{t("story.p6")}</p>
              <p>{t("story.caption3")}</p>
            </div>
          </DisclosureRow>
        </div>
      </FadeInSection>

      {/* ======== The difference (two-column table, MEH-841) ========
          The pull-quote is this section's heading (MEH-2211). */}
      <FadeInSection as="section" data-testid="about-comparison" {...REVEAL_PRESET} className="bg-background pt-5 pb-9 md:py-14 scroll-mt-24">
        <div className="max-w-3xl mx-auto px-4 md:px-12">
          <SectionHeading size="content" className="leading-tight mb-4">
            {t("parallax.quote")}
          </SectionHeading>
          {/* 05/11 (Sapir, option A): a two-column table replaced the gold-dot
              spine. The spine read as a timeline (step 1 → 2 → 3) while the
              content is an unordered comparison, and the «בסופר —» prefix on
              every row hid the other side of it. Column heads now carry the
              two sides; «מה שמשתנה בדרך» was dropped with the spine. The
              /about/process exit link that sat here was dropped too: the
              verification section and the closing band already link there. */}
          {/* MEH-2827 (FinalAbout): the Mehamakor column is a lifted card
              column — surface-card fill, side borders, rounded ends, the seed
              mark on its head, a ✓ on each of its cells and a − on each
              supermarket cell. Gold header rule instead of the black one;
              58/42 widths. border-separate so the column's own borders and
              rounded corners render (collapse would merge them away). The
              icons are aria-hidden: the copy carries the meaning, and the
              <table>/<th>/<td> semantics are unchanged. */}
          <table className="w-full table-fixed border-separate border-spacing-0">
            <colgroup>
              <col style={{ width: "58%" }} />
              <col style={{ width: "42%" }} />
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className="pb-2.5 pt-3 ps-3 text-start align-bottom font-body-md text-sm md:text-sm font-semibold text-primary-dark bg-surface-card border-x border-t border-border border-b border-b-accent/35 rounded-t-xl">
                  <span className="inline-flex items-center gap-1.5">
                    <Image src="/logo.svg" alt="" aria-hidden="true" width={18} height={18} unoptimized />
                    {tCompare("col_brand")}
                  </span>
                </th>
                <th scope="col" className="pb-2.5 pt-3 ps-3 text-start align-bottom font-body-md text-sm md:text-sm font-semibold text-fg-muted border-b border-b-accent/35">
                  {/* Same box as the brand head's logo row (18px), so both
                      column names sit on one line (Sapir 22/12: «לא סימטרי»). */}
                  <span className="inline-flex items-center min-h-[18px]">
                    {tCompare("col_super")}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {COMPARE_STOPS.map((row, i) => (
                <tr key={row}>
                  <th
                    scope="row"
                    className={`py-3 md:py-5 ps-3 pe-4 md:pe-8 text-start align-top font-headline-md font-bold text-primary-dark text-lg md:text-xl leading-snug bg-surface-card border-x border-b border-border ${i === COMPARE_STOPS.length - 1 ? "rounded-b-xl" : ""}`}
                  >
                    <span className="flex gap-2">
                      <Check size={18} weight="bold" aria-hidden="true" className="mt-1 shrink-0 text-primary" />
                      <span>{tCompare(`${row}_brand`)}</span>
                    </span>
                  </th>
                  <td className="py-3 md:py-5 ps-3 align-top font-body-md text-fg-muted text-base md:text-lg leading-relaxed border-b border-border">
                    <span className="flex gap-2">
                      <Minus size={16} aria-hidden="true" className="mt-1.5 shrink-0 text-fg-muted/70" />
                      <span>{tCompare(`${row}_super`)}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </FadeInSection>

      {/* ======== How we choose, with the badges ========
          Merges the criteria and «מה אומרים התגים» (MEH-3667): both answer
          «מי בדק את העסקים». The badge box keeps the old anchors
          #verification, #editors-pick and #community-leader, so links already
          out there still land on the badges. In-app links go to
          /about/badges#<anchor> (lib/badges.js) or /about/process.
          SHOW_VERIFICATION still gates the verified seal. */}
      <FadeInSection as="section" {...REVEAL_PRESET} className="bg-background py-9 md:py-14 scroll-mt-24">
        <div className="read-lines max-w-3xl mx-auto px-4 md:px-12 font-body-md text-base text-text/90 leading-relaxed">
          <SectionHeading size="content" className="leading-tight">
            {t("values.heading")}
          </SectionHeading>
          <p className="mt-2">{t("values.intro")}</p>
          {/* Screen review 1/1/2027: one card, one row per value and the badges
              as its last row, as on /about/badges; no beige band of its own. */}
          <div className="mt-4 divide-y divide-border rounded-2xl border border-border bg-surface-card px-4 md:px-6">
            {VALUES.map(({ key }) => (
              <article key={key} className="py-3.5">
                <h3 className="font-headline-md font-bold text-text text-lg">
                  {t(`values.${key}.title`)}
                </h3>
                <p className="text-fg-muted leading-normal mt-0.5">
                  {t(`values.${key}.body`)}
                </p>
              </article>
            ))}
            <div data-testid="about-trust" className="relative py-4 space-y-3">
              {SHOW_VERIFICATION && <span id="verification" aria-hidden="true" className="absolute top-0 scroll-mt-24" />}
              <span id="editors-pick" aria-hidden="true" className="absolute top-0 scroll-mt-24" />
              <span id="community-leader" aria-hidden="true" className="absolute top-0 scroll-mt-24" />
              <ul data-testid="about-badge-faces" className="flex flex-wrap items-center gap-2">
                {SHOW_VERIFICATION && (
                  <li>
                    <VerifiedChip label={tTier("verified_label")} />
                  </li>
                )}
                <li>
                  <span
                    data-testid="editors-pick-chip"
                    className={`inline-flex items-center text-compact px-2.5 py-0.5 rounded-full font-medium ${COLOR_CLASSES.accent}`}
                  >
                    {tBadgeCopy("recommended.label")}
                  </span>
                </li>
                <li>
                  <span data-testid="community-chip" className="inline-flex items-center rounded-full border font-medium text-compact px-2 py-0.5 bg-warning-50 text-warning-700 border-warning-200">
                    {tTrust("tier_4.label")}
                  </span>
                </li>
              </ul>
              <p>{t("values.licence")}</p>
              <p>{t("values.not_for_sale")}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-col">
            <ExitLink href="/about/badges" testId="about-badges-link" spacing="min-h-touch">
              {t("badges_link.label")}
            </ExitLink>
            <ExitLink href="/about/process" testId="about-process-link" spacing="min-h-touch">
              {tProcess("crosslink_from_about")}
            </ExitLink>
          </div>
        </div>
      </FadeInSection>

      {/* MEH-4506: what a customer can do here beyond searching. */}
      <WhatYouCanDo />

      {/* ======== Two listed businesses' own photos (22/12) ======== */}
      <FadeInSection as="section" {...REVEAL_PRESET} className="bg-background pb-9 md:pb-14">
        <div className="max-w-3xl mx-auto px-4 md:px-12">
          <figure data-testid="about-band-duo" className="m-0">
            <div className="grid grid-cols-2 gap-2.5 md:gap-4">
              {[
                { photo: DUO_REAR, alt: "img.duo_rear_alt" },
                { photo: DUO_FRONT, alt: "img.duo_front_alt" },
              ].map(({ photo, alt }) => (
                <div key={photo.slug} className="relative aspect-[5/4] rounded-lg overflow-hidden bg-background-alt">
                  <Image
                    // No ratio: 5:4 is not a crop we store, and asking for it kept
                    // both photos on Cloudinary, uncropped, for every view. The
                    // box crops them (object-cover), as before.
                    src={optimizeCloudinary(photo.src, { width: DUO_WIDTH })}
                    alt={tAbout(alt)}
                    fill
                    sizes="(min-width: 768px) 328px, 46vw"
                    className="object-cover"
                    priority={false}
                  />
                </div>
              ))}
            </div>
            <figcaption className="mt-2 font-body-md text-sm text-fg-muted leading-snug">
              {tAbout.rich("img.duo_credit", {
                rear: (chunks) => creditName(DUO_REAR.slug, chunks),
                front: (chunks) => creditName(DUO_FRONT.slug, chunks),
              })}
            </figcaption>
          </figure>
        </div>
      </FadeInSection>

      {/* ======== 06 — Testimonials (slim invitation band) — MEH-1112 render-gated ======== */}
      {SHOW_TESTIMONIALS && (
        <FadeInSection as="section" {...REVEAL_PRESET} className="bg-background py-9 md:py-14 scroll-mt-24">
          <div className="max-w-3xl mx-auto px-4 md:px-12 text-center">
            <div className="border-y border-border py-12 md:py-14">
              <SectionHeading className="leading-tight max-w-[18ch] mx-auto">
                {t("testimonials.heading")}
              </SectionHeading>
              <p className="font-body-md text-fg-muted text-base md:text-lg mt-4 max-w-[42ch] mx-auto">
                {t("testimonials.subtitle")}
              </p>
              <Link
                href="/contact"
                className="inline-flex items-center gap-2 mt-6 text-primary font-semibold hover:underline"
              >
                {t("testimonials.cta")}
                <ArrowLeft size={18} aria-hidden="true" className="ltr:rotate-180" />
              </Link>
            </div>
          </div>
        </FadeInSection>
      )}

      {/* ======== 06b — Shopper FAQ (MEH-4406) ======== */}
      {/* The questions a shopper asks before buying (Edentory's home FAQ, 14/12).
          A server slot, so its FAQPage JSON-LD is in the first HTML. */}
      {/* The hub lists are wider; here the rows keep this page's column. */}
      {faq && <div className="bg-background [&>section]:max-w-3xl md:[&>section]:px-12">{faq}</div>}

      {/* ======== The close: every way on, then one button ========
          One band on the full brand green (MEH-2439). It took in the contact
          section that stood under it (MEH-2832), so the page ends once. The button is last: over
          the first heading it read as part of «a business that deserves a home».
          id="contact" stays for old /about#contact links (MEH-1113); the
          form itself is on /contact. */}
      {/* Questions and ideas: a card on the page colour, like the ones above it. */}
      <FadeInSection as="section" {...REVEAL_PRESET} className="bg-background pb-9 md:pb-14">
        <div id="contact" data-chat-hide="" className="max-w-3xl mx-auto px-4 md:px-12 scroll-mt-24">
          <SectionHeading size="content" className="leading-snug">{t("contact.heading")}</SectionHeading>
          <ul className="mt-4 divide-y divide-border rounded-2xl border border-border bg-surface-card px-4 md:px-6">
            <CloseLink href="/contact" testId="about-contact-link">{tNav("contact")}</CloseLink>
            <CloseLink href="/recommend" testId="about-close-recommend-link">{tNav("recommend")}</CloseLink>
            <CloseLink href="/about/why-local" testId="about-close-why-local-link">{t("cta.why_local_link")}</CloseLink>
          </ul>
        </div>
      </FadeInSection>

      {/* ======== The close: one band, one button ========
          The green band speaks to businesses only (MEH-2439): one heading, one
          button, one quiet link. The map button is in the hero. */}
      <FadeInSection as="section" data-testid="about-close" data-meets-footer="" {...REVEAL_PRESET} className="bg-primary text-background py-9 md:py-14 scroll-mt-24">
        <div className="max-w-3xl mx-auto px-4 md:px-12">
          <SectionHeading size="content" className="text-background leading-snug">{t("cta.heading")}</SectionHeading>
          {/* Phone: the link centred under the full-width button. Wider: beside it. */}
          <div className="mt-5 flex flex-col sm:flex-row items-center gap-x-6 gap-y-3">
            <LocaleLink href="/join" data-testid="about-close-join-link" className={`${buttonLook("onDark", "lg")} w-full sm:w-auto font-semibold`}>
              {t("cta.register")}
            </LocaleLink>
            <LocaleLink href="/about/for-businesses" data-testid="about-biz-strip" className="inline-flex items-center min-h-touch font-body-md font-semibold text-background underline underline-offset-4 decoration-background/50 hover:decoration-background rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark">
              {tAbout("biz_strip")}
            </LocaleLink>
          </div>
        </div>
      </FadeInSection>

      {/* Subtle film grain — tactile warmth over the cream. Inline SVG feTurbulence
          (monochrome, data-URI, LCP-safe), pointer-events-none, ~3.5% so it reads as
          depth, not visible noise. Top film (not a behind-bg layer) because the tonal
          section fills are opaque — a layer behind them wouldn't show through. Scoped
          to /about via absolute inset-0 on this relative root; full-bleed, RTL-neutral. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-decor opacity-[0.035]"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='aboutGrain'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23aboutGrain)'/%3E%3C/svg%3E\")",
          backgroundRepeat: "repeat",
        }}
      />
    </div>
  );
}
