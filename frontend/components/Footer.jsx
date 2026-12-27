// @ts-check
"use client";

// MEH-2578: locale-aware Link — next/link dropped the /en prefix, and with
// localeDetection off an /en reader landed on the Hebrew page.
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-3628
// MEH-2850: every Link element here carries prefetch={false} — the footer is
// chrome on every page and links a dozen static pages; on a short page (or
// once scrolled into view) each would be prefetched IN FULL. See Header.jsx.
import Image from "next/image";
import { useState, useEffect } from "react";
import { InstagramLogo, FacebookLogo, TiktokLogo, YoutubeLogo, ArrowRight, CaretDown } from "@phosphor-icons/react";
import { useTranslations, useLocale } from "next-intl";
import revealOnMount from "@/lib/reveal-on-mount";
import ButtonSpinner from "@/components/ButtonSpinner";
import CollectionNotice from "@/components/CollectionNotice";
import api from "@/lib/api";
import { humanCheck } from "@/lib/human-check"; // MEH-4467
import { detailToMessage } from "@/lib/errors";
import { BRAND_NAME, BRAND_NAME_LATIN } from "@/lib/constants";
import { FOOTER_PROFILES } from "@/lib/brand-profiles";
import { PRICING_PATH } from "@/lib/pricing";
import { WHAT_YOU_CAN_DO_ID } from "@/lib/about-anchors";
import { ORDERS_GUIDE_PATH } from "@/lib/orders-guide";
import { useExperiencesNavGate } from "@/lib/use-experiences-nav-gate";
import { useEventsNavGate } from "@/lib/use-events-nav-gate";
import { useHubNavGate } from "@/lib/use-hub-nav-gate";
import { useAuth } from "@/lib/auth-context";
import { openCookieSettings } from "@/lib/cookie-consent";
import ShareSiteActions from "@/components/ShareSiteActions";
import Seed from "@/components/brand/Seed";
import { useSeedRainTaps } from "@/components/brand/SeedRain";
import { SEEDS_DARK } from "@/lib/brand-seeds";

// MEH-2998: the © year is the Israel calendar year, so the server (UTC) and
// every browser agree on it on New Year's night — see lib/established-year.
import { currentIsraelYear } from "@/lib/established-year";
import LanguageToggle from "@/components/LanguageToggle";
import ExternalLink from "@/components/ui/ExternalLink";
import Heading from "@/components/ui/Heading";
import Pressable from "@/components/ui/Pressable";

// MEH-2109: the icon for each footer profile in lib/brand-profiles FOOTER_PROFILES.
const SOCIAL_ICONS = { instagram: InstagramLogo, facebook: FacebookLogo, tiktok: TiktokLogo, youtube: YoutubeLogo };

/**
 * Footer (MEH-37 redesign) — brings the implementation in line with the
 * canonical docs/DESIGN.md §Footer spec.
 *
 * Structure (top → bottom):
 *   1. Body — Brand / Navigation (three link groups) / Newsletter: five
 *      columns from xl:, three rows from md:, stacked on a phone. The Navigation
 *      column carries the quiet producer nav-link → /register/producer
 *      (MEH-721). The dedicated "add business" pitch panel that used to
 *      sit above this body was removed in MEH-721 — the producer CTA now
 *      lives on /about/for-businesses (MEH-923) + this nav-link.
 *   2. Copyright bar — © line on the right, four utility links on the left
 *      (login · terms · privacy · accessibility).
 *
 * Scope guarantees:
 *   - POST /newsletter endpoint untouched (still the submit target).
 *   - No other pages modified.
 *
 * MEH-867 (footer compliance): every footer ink moved off raw inline hex
 * onto brand tokens (bg-primary-dark + green-50/green-100), all AA-passing
 * on the dark surface (≥6.3:1 vs the prior #6a8a6a 2.6:1 / #9ab89a 4.3:1
 * fails); added the IS-5568 accessibility-statement link; nav-column h3
 * dropped Hebrew uppercase/tracking; sr-only <h2> anchors the heading
 * hierarchy; the newsletter-submit arrow is Phosphor ArrowRight +
 * rtl:rotate-180 — bidi-correct (forward in both he and en). (The CTA
 * arrow was removed with the pitch panel in MEH-721.)
 *
 * History:
 *   - MEH-721: producer-CTA pitch panel moved out of global footer →
 *     /about/for-businesses + footer nav-link.
 *   - MEH-976: newsletter input switched to unicode-bidi:plaintext (+ pe-11)
 *     so the Hebrew placeholder no longer collides with the submit arrow;
 *     replaces the MEH-968 dir="ltr" + ps-11 attempt.
 *   - MEH-4467 (Sapir 23/12): from md: up the link groups sit side by side,
 *     so the footer is half as tall from xl:, a third shorter at md:. «גלו» (at most 9 links) is never
 *     taller than its neighbours (9 and 8), so a gated link that arrives late
 *     no longer moves anything and MEH-3847's height hold (discoverReserve)
 *     is gone.
 *   - MEH-4467 (Sapir 23/12): on a phone the empty bands shrink, same links,
 *     every tap target still 44px. The social links went back under the
 *     brand sentence (Sapir 26/12: beside the logo was not what she wanted).
 *   - MEH-4467 (Sapir 26/12): no «רישיונות קוד פתוח» link in the footer. The
 *     file stays at /third-party-licenses.txt (scripts/third-party-licenses.mjs).
 *   - MEH-3080: the brand column says the consumer brand sentence
 *     (nav.footer.brand_line); the ADR-011 tagline, a promise to business
 *     owners, opened the «לבתי עסק» group (nav.footer.brand_tagline).
 *   - MEH-3200 (Sapir 12/12): that tagline left the footer — on a phone it
 *     opened the folded «לבתי עסק» group as a paragraph before the links and
 *     she was not sure it belonged there. The group is links only now.
 */
/** @param {{ year?: number }} props */
export default function Footer({ year }) {
  const t = useTranslations();
  // MEH-4380: the brand column's name follows the site language, like the
  // header lockup («Mehamakor» on /en).
  const brandName = useLocale() === "en" ? BRAND_NAME_LATIN : BRAND_NAME;
  // MEH-4420 (small delight 15): five quick taps on the logo → seed rain.
  const seedRain = useSeedRainTaps();
  // MEH-3059: prefetch on intent (the footer was first; /producers renders per
  // request). MEH-3628: the helper is shared with BottomNav and Header.
  const intentPrefetch = useIntentPrefetch();
  // MEH-2554: «כניסה לחשבון» is a guest link — a signed-in reader saw it too.
  const { user } = useAuth();
  // MEH-721: producer-CTA panel moved out of global footer — see file-header History block.
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState(null); // null | 'loading' | 'success' | 'error'
  const [message, setMessage] = useState("");
  // MEH-2397: on mobile each link group is a closed accordion row. Desktop
  // (md:) renders the heading as plain text — an inert `<button
  // aria-expanded="false">` there would still sit in the tab order and tell a
  // screen reader the (visible) list is collapsed. SSR and the first client
  // render are the mobile markup (closed), so there is no hydration diff; the
  // media query flips it in an effect. `md:flex` on the list keeps the links
  // visible on desktop even before the effect runs.
  const [openGroup, setOpenGroup] = useState(null);
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const mq = window.matchMedia("(min-width: 768px)");
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const handleSubscribe = async (e) => {
    e.preventDefault();
    if (!email) return;
    setStatus("loading");
    setMessage("");
    // The column, not the form: the form's arrow button is centred on its height.
    const host = e.currentTarget.closest("#newsletter");
    try {
      await api.post("/newsletter", { email }, ...(await humanCheck("newsletter", host)));
      setStatus("success");
      setMessage(t("nav.footer.newsletter_success"));
      setEmail("");
    } catch (err) {
      setStatus("error");
      setMessage(detailToMessage(err.response?.data?.detail) || t("error.generic"));
    }
  };

  // MEH-1918: shared with the Header so one page load makes one request.
  const showExperiences = useExperiencesNavGate();
  // MEH-2369: same idea for events — no upcoming event, no link.
  const showEvents = useEventsNavGate();
  // MEH-2858: no orphan lists — group buys and rescue bags join «גלו» the
  // same way, only while they have at least one public item.
  const showGroupBuys = useHubNavGate("groupBuys");
  const showRescue = useHubNavGate("rescue");

  // MEH-1177 (ADR-024): the flat 8-link nav mixed two audiences (readers +
  // producers). NN/g "Footers 101" — group links by secondary audience rather
  // than dumping them in one column. Copy locked by Sapir 13/07.
  // MEH-2858 (Sapir 09/11): three groups — «גלו» (what to find on the site),
  // «עלינו» (who we are), «לבתי עסק». Baymard: footer links grouped by meaning;
  // Etsy / Airbnb / Meetup split "about" from "discover" the same way. The
  // «גלו עסקים» → / link is gone: it read like «כל בתי העסק», and the logo in
  // the brand column already links home.
  const discoverLinks = [
    // MEH-1060 (SEO-09): link to the /producers index — the crawlable catalog
    // walk was previously reachable only via sitemap/pagination, not the footer.
    // MEH-3059: /producers renders per request (?page=N), so with prefetch off
    // the tap painted the site-wide brand loader. Prefetching on intent (hover,
    // touch, focus) fetches only down to producers/loading.js — the page-shaped
    // skeleton — and only for someone about to tap. prefetch={false} stays.
    { href: "/producers", label: t("nav.footer.producers"), intentPrefetch: true },
    { href: "/map", label: t("nav.map") },
    // Sapir 26/12: the season hub (MEH-4406) and the category index (MEH-4615)
    // were reachable only from one home section and the category pages. The
    // labels are each page's approved heading (nav.footer.season, which the
    // season page's H1 reads too; producers.filters.category_all). Every page offered to Google has a
    // footer decision in FooterCoverageGuard.test.js (NOT_IN_FOOTER).
    { href: "/categories", label: t("producers.filters.category_all") },
    { href: "/producers/season", label: t("nav.footer.season") },
    // MEH-4785: a guest on a computer has no account menu, so this is her way
    // back to what she saved.
    { href: "/favorites", label: t("nav.favorites") },
    ...(showEvents ? [{ href: "/events", label: t("nav.footer.events") }] : []),
    // MEH-1918: data-gated — the experiences link joins "גלו" only once
    // /experiences has real supply (see lib/use-experiences-nav-gate.js). It
    // sits next to /events because the two are the same kind of thing to a
    // reader: something happening, on a date.
    ...(showExperiences
      ? [{ href: "/experiences", label: t("nav.footer.experiences") }]
      : []),
    ...(showGroupBuys ? [{ href: "/group-buys", label: t("nav.footer.group_buys") }] : []),
    ...(showRescue ? [{ href: "/rescue", label: t("nav.footer.rescue") }] : []),
  ];
  const aboutLinks = [
    { href: "/about", label: t("nav.footer.about") },
    // MEH-4506: what a customer can do beyond searching (alerts, orders,
    // restock, waitlist), the /about block of components/about/WhatYouCanDo.jsx.
    { href: `/about#${WHAT_YOU_CAN_DO_ID}`, label: t("nav.footer.how_it_works") },
    // MEH-2109: customers search and order through their own assistant
    // (customer MCP); the business twin sits in «לבתי עסק». Next to «מה אפשר
    // לעשות כאן» since 26/12: with the season and category links «גלו» would
    // outgrow its neighbours once the hubs arrive (FooterLinkColumns.test.jsx).
    { href: "/mcp#customers", label: t("nav.footer.ai_order") },
    // MEH-1289: reader-facing "why local" editorial page.
    { href: "/about/why-local", label: t("nav.footer.why_local") },
    // MEH-3265: the badges explainer was linked only from /about and the badge
    // popovers. The label repeats the page's approved H1 (about_badges.h1) —
    // its own key, because about_badges is a server-only namespace.
    { href: "/about/badges", label: t("nav.footer.badges") },
    // MEH-4406: the shopper FAQ on /about (HubFaq, anchor #faq).
    { href: "/about#faq", label: t("nav.footer.faq_shoppers") },
    // MEH-1160: reader-facing share page — the site-level viral loop.
    // MEH-2827 PR 5: /share became the «ספרו עלינו» section of /recommend
    // (/share 308s there too); the label is unchanged.
    // «המליצו על בית עסק» sits in «עלינו» next to «ספרו עלינו» (Sapir 13/11):
    // both are a reader helping the site, both land on /recommend. It was in
    // the utility row (MEH-2633), then briefly in «גלו» (MEH-3042).
    { href: "/recommend", label: t("nav.footer.recommend") },
    { href: "/recommend#share", label: t("share_page.footer_link") },
    // MEH-2109 (ora `api-docs-link`, 09/12): the public API and MCP docs, one
    // tap from every page, where sites put «Developers» in their footer.
    // /developers: the path agent scanners (ora.ai) look for; next.config
    // redirects it to the /mcp docs page, MEH-2109.
    { href: "/developers", label: t("nav.footer.developers") },
  ];
  const businessLinks = [
    // MEH-721/995: the canonical recruitment door; the wizard stays one tap
    // away via /join's single CTA.
    { href: "/join", label: t("nav.footer.add_business") },
    // Sapir 22/12/2026: every tool, the free checks and the pricing calculator
    // in one place (shopify.com/tools, Airbnb /host). The label repeats the
    // page's approved title (seo.join_tools.title).
    { href: "/join/tools", label: t("nav.footer.tools") },
    // The orders guide (MEH-3981) next to the recruitment door, for a
    // business that already joined and is looking for how to take orders
    // (Smadar 29/11). Reuses the approved label of the /join row.
    { href: ORDERS_GUIDE_PATH, label: t("join.guide_link") },
    // MEH-3219: the price list is one tap from every page, in the business
    // group only; the reader-facing groups carry no price.
    { href: PRICING_PATH, label: t("pricing.link_footer") },
    { href: "/about/process", label: t("nav.footer.process") },
    { href: "/about/for-businesses", label: t("nav.footer.faq_businesses") },
    // MEH-3265: the guides index was reachable only from /about/for-businesses.
    // The label repeats the page's approved title (guides.index.meta_title) —
    // its own key, because guides is a server-only namespace.
    { href: "/about/for-businesses/guides", label: t("nav.footer.guides") },
    // MEH-2109: owners manage their page from Claude or ChatGPT (owner MCP).
    { href: "/mcp#business", label: t("nav.footer.ai_manage_page") },
  ];

  return (
    <footer data-site-footer className="mt-16 bg-primary-dark text-green-50">
      <div className="max-w-7xl mx-auto px-4 pt-6 pb-4 md:py-10">
        {/* MEH-721: the "add your business" pitch panel was removed from the
            global footer. The producer CTA stays reachable via the quiet
            footer nav-link below and the /about/for-businesses CTAs (MEH-923). */}
        {/* ================= Body ================= */}
        <div className="grid grid-cols-1 gap-6 md:gap-8 xl:grid-cols-[1.3fr_1fr_1fr_1fr_1.3fr]">
          {/* Column 1 — Brand. MEH-867: sr-only <h2> doubles as the footer
              section anchor AND the brand-column heading, so the nav/newsletter
              <h3>s nest cleanly (no h2→h3 skip) and every column is titled.
              From md: to xl: it is one row; on a phone the logo, the sentence
              and the social links are three rows (MEH-4467). */}
          <div className="flex flex-wrap items-center justify-between gap-y-2 md:max-xl:flex-nowrap md:max-xl:gap-6 xl:block">
            <h2 className="sr-only">{brandName}</h2>
            {/* MEH-991 (NAV-18): the css-invert on logo-footer.png flattened the
                5-color petal mark to flat white. Use the purpose-built graded-cream
                dark-surface mark (logo-on-warm-dark.svg — square mark, no lockup
                asset exists) + wordmark text, per the P6 light-lockup treatment. */}
            <Link prefetch={false} href="/" onClick={seedRain.onClick} aria-label={t("nav.footer.brand_aria")} className="inline-flex min-h-touch shrink-0 items-center gap-2 md:gap-3 xl:mb-4">
              <Image
                src="/logo-on-warm-dark.svg"
                alt=""
                width={48}
                height={48}
                aria-hidden="true"
                className="size-[40px] md:size-[48px]"
              />
              <span className="font-headline-md font-bold text-xl text-background">
                {brandName}
              </span>
            </Link>
            {seedRain.rain}
            {/* MEH-3080 (home research 11/12): the brand column is read by
                someone looking for food, so it carries the consumer brand
                sentence (BRAND.md §1b: a consumer → CANONICAL_SENTENCE). The
                ADR-011 tagline speaks to business owners and moved to the
                «לבתי עסק» group below, its own audience.
                It comes before the social links, as it did up to v1.5.50: on a
                phone the icons are a row of their own under it, at the start,
                not beside the logo (Sapir 26/12, MEH-4467). The end padding
                keeps its 320px measure on the full phone row. */}
            <p className="w-full pe-[calc(100%-20rem)] text-sm leading-relaxed text-green-50 md:max-w-xs md:pe-0" data-testid="footer-brand-line">
              {t("nav.footer.brand_line")}
            </p>
            {/* MEH-2417: the four icon profiles as ONE row of equal icon links, in
                FOOTER_PROFILES order (lib/brand-profiles, MEH-2109). Instagram used to sit alone above as icon +
                "@meha_makor" text with the other three as bare icons below — two
                styles for one job (Sapir circled it, 27/10). No visible text, so
                the sr-only label IS the accessible name and the MEH-2308 2.5.3
                mismatch cannot arise. 44×44 tap targets (MEH-2311). Use the pixel-sized touch token
                so text scaling does not double icon-only links, and keep the
                optical offset from xl:, where the list starts its own row. */}
            <ul className="flex flex-wrap items-center xl:-ms-[12px] xl:mb-2">
              {FOOTER_PROFILES.map(({ network, url: href }) => {
                const Icon = SOCIAL_ICONS[network];
                const label = `nav.footer.${network}_aria`;
                return (
                  <li key={href}>
                    <ExternalLink
                      href={href}
                      newTab
                      className="inline-flex size-touch items-center justify-center text-green-100 hover:text-white transition"
                    >
                      <Icon size={20} aria-hidden="true" />
                      <span className="sr-only">{t(label)}</span>
                    </ExternalLink>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Column 2 — Navigation. MEH-1177: split into audience groups
              (MEH-2858: three — «גלו» · «עלינו» · «לבתי עסק»),
              each with its own real <h3> heading (MEH-867 hierarchy: sr-only h2
              brand → h3 sections). MEH-1278 put the two groups side-by-side on
              mobile; MEH-2397 replaced that with stacked, closed accordion
              rows — one per group, three since MEH-2858 (the open 2-col grid
              still cost ~340px on every page and the footer outgrew the
              content on /login). From md: every list is open and the three
              groups are three equal columns between the brand and the
              newsletter: a row of their own to xl:, then three equal tracks of
              the five with the same gap (MEH-4467). The order on screen is the
              order in the HTML at every width (VisualOrderGuard, MEH-2747). */}
          <nav
            aria-label={t("nav.footer.nav_aria")}
            className="flex flex-col divide-y divide-white/10 border-y border-white/10 md:grid md:grid-cols-3 md:gap-8 md:divide-y-0 md:border-0 xl:col-span-3"
          >
            {[
              { id: "footer-group-discover", heading: t("nav.footer.group_discover_heading"), links: discoverLinks },
              { id: "footer-group-about", heading: t("nav.footer.group_about_heading"), links: aboutLinks },
              // MEH-3200: no intro line — the ADR-011 tagline left the footer.
              { id: "footer-group-business", heading: t("nav.footer.group_business_heading"), links: businessLinks },
            ].map((group) => {
              const open = openGroup === group.id;
              return (
                <div key={group.id}>
                  {/* MEH-867: AA-token ink + no uppercase/tracking — Hebrew has no
                      uppercase, and letter-spacing harms RTL legibility.
                      MEH-1281: 13px + font-semibold so the group heading outweighs
                      its links. MEH-2397: the heading is a 44px accordion button on
                      mobile (Baymard: mobile footers fold link groups; the ~340px
                      of open lists was the largest block on every page). From md:
                      up (matchMedia) the heading is plain text — no button, no
                      caret, nothing in the tab order. */}
                  <Heading level={3} size={5} className="text-green-100 md:mb-3">
                    {isDesktop ? (
                      group.heading
                    ) : (
                      <Pressable
                        type="button"
                        aria-expanded={open}
                        aria-controls={group.id}
                        onClick={() => setOpenGroup(open ? null : group.id)}
                        className="flex w-full min-h-touch items-center justify-between gap-2 text-start md:min-h-0"
                      >
                        {group.heading}
                        <CaretDown
                          size={16}
                          aria-hidden="true"
                          className={`shrink-0 transition-transform md:hidden ${open ? "rotate-180" : ""}`}
                        />
                      </Pressable>
                    )}
                  </Heading>
                  {/* The element the heading button controls (aria-controls)
                      holds the group's links, so they fold on a phone. */}
                  <div
                    id={group.id}
                    className={`${open ? "flex" : "hidden"} md:flex flex-col`}
                  >
                    <ul className="flex flex-col pb-4 md:pb-0">
                      {group.links.map((link) => (
                        <li key={link.href + link.label}>
                          {/* MEH-1103: inline fontSize → utility class (13px unchanged)
                              — interactive text carries no inline font sizing. */}
                          <Link prefetch={false}
                            href={link.href}
                            {...(link.intentPrefetch ? intentPrefetch(link.href) : {})}
                            className="flex w-fit min-w-touch min-h-touch items-center text-sm text-green-100 hover:text-white transition md:min-h-8 md:min-w-8"
                          >
                            {link.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              );
            })}
          </nav>

          {/* Column 3 — Newsletter */}
          {/* MEH-1963: `id="newsletter"` is the scroll target for any "notify
              me" CTA. It sits on the column, not on the <input>, so the jump
              lands on the heading and the field together rather than on a bare
              text box. The Footer renders site-wide, so `#newsletter` resolves
              from every page — which is what lets ProducersClient link to it
              in-page instead of navigating to /about. */}
          <div id="newsletter" className="md:max-xl:grid md:max-xl:grid-cols-2 md:max-xl:gap-8">
            <h3
              className="font-headline-md text-white mb-4 md:max-xl:mb-0 md:max-xl:pt-2"
              style={{ fontSize: "16px" }}
            >
              {t("nav.footer.newsletter_heading")}
            </h3>
            <div>
              <form onSubmit={handleSubscribe} className="relative">
                <label htmlFor="footer-newsletter-email" className="block text-sm text-green-50">
                  {t("nav.footer.newsletter_label")}
                </label>
                <input
                  id="footer-newsletter-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("nav.footer.newsletter_placeholder")}
                  /* MEH-976: unicode-bidi:plaintext → Hebrew placeholder resolves RTL (opposite the end-0 arrow → clear gap), typed Latin email resolves LTR; pe-11 reserves the 44px on the arrow side for the LTR value. Replaces MEH-968 dir="ltr"+ps-11. */
                  className="w-full bg-transparent text-white placeholder:text-white/70 outline-none focus-visible:ring-2 focus-visible:ring-white/70 rounded-sm py-2 pe-11 min-h-11"
                  style={{ borderBottom: "1px solid rgba(255,255,255,0.55)", unicodeBidi: "plaintext" }}
                />
                <Pressable
                  type="submit"
                  disabled={status === "loading"}
                  aria-label={t("nav.footer.newsletter_submit")}
                  className="absolute end-0 bottom-0 flex h-11 w-11 items-center justify-center text-white hover:text-green-100 transition disabled:opacity-50"
                >
                  {status === "loading" ? (
                    <ButtonSpinner />
                  ) : (
                    // MEH-867: bidi-correct submit affordance — ArrowRight points
                    // forward in LTR/en; rtl:rotate-180 flips it leftward (forward
                    // in RTL reading direction). Replaces a raw "→" glyph.
                    <ArrowRight size={18} weight="bold" aria-hidden="true" className="rtl:rotate-180" />
                  )}
                </Pressable>
              </form>
              {/* MEH-1981: notice-at-collection (Privacy Law Amendment 13 §11) —
                  purpose of the one field this form takes, with the /privacy
                  link, directly under the field. `tone="on-dark"` because the
                  component's default primary-green link is unreadable on
                  bg-primary-dark. Copy derived from the five lines approved
                  02/09 (rule 22). */}
              <CollectionNotice
                message={t("privacy.collection_notice.newsletter")}
                linkLabel={t("nav.footer.newsletter_privacy")}
                testId="newsletter-collection-notice"
                tone="on-dark"
              />
              {message && (
                <p
                  ref={revealOnMount}
                  role="status"
                  aria-live="polite"
                  className={`text-sm mt-3 ${status === "success" ? "text-green-50" : "text-error-on-dark"}`}
                >
                  {message}
                </p>
              )}
              {/* MEH-2827 PR 5: right after joining is when a reader is most
                  likely to pass the site on. One «שתפו» (the phone's own share
                  sheet), on-dark colours; shares the site URL. */}
              {status === "success" && (
                <div className="mt-4 rounded-lg border border-background/15 bg-background/5 p-4" data-testid="newsletter-share">
                  <p className="text-sm font-semibold text-background">{t("share_page.h1")}</p>
                  <ShareSiteActions layout="compact" tone="dark" className="mt-3" />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* MEH-2833 (seed layer, board 6): the divider above the © line is a
            row of the five seeds in the on-dark set, logo order, then a hairline
            filling the rest. Decoration only. Replaces the plain top border. */}
        <div aria-hidden="true" data-testid="footer-seed-row" className="flex items-center gap-1.5 mt-5 md:mt-8">
          {SEEDS_DARK.map((seed) => (
            <Seed key={seed.name} color={seed.fill} size={10} />
          ))}
          <span className="h-px flex-1 bg-background/25 ms-1.5" />
        </div>

        {/* ================= Copyright bar ================= */}
        <div
          className="flex flex-col lg:flex-row items-center justify-between gap-1 lg:gap-3"
          style={{ paddingTop: "12px" }}
        >
          {/* MEH-788 copy-Δ: P5-v2 bottom-row lock — wordmark only; the leaf
              emoji dropped per the UI-surface emoji LOCK (MEH-657). */}
          <p className="shrink-0 whitespace-nowrap text-xs text-green-100">
            © {year ?? currentIsraelYear()} {t("footer.copyright")}
          </p>
          {/* MEH-2417: wraps (and centres) at 375 instead of running five links
              edge to edge under the floating back-to-top button. */}
          <ul className="flex flex-wrap items-center justify-center gap-x-4 md:gap-y-2" data-testid="footer-utility-links">
            {/* Language switch for every visitor, signed in or not. The desktop
                header globe is moving into the account menu (Sapir 04/12), which a
                guest never opens, so the footer is a guest's way to /en and back
                (MEH-1698: no page may be a one-way door). The link names the
                target language in its own script. First in the row: the end of the
                row sits under the floating chat launcher on desktop. */}
            <li>
              <LanguageToggle
                variant="text"
                className="inline-flex items-center justify-center min-h-touch min-w-touch text-sm text-green-100 hover:text-white transition"
              />
            </li>
            {[
              ...(user ? [] : [{ href: "/login", label: t("nav.footer.login") }]),
              { href: "/terms", label: t("nav.footer.terms") },
              // How to cancel an order, a sign-up, a group buy or a bag. Consumer
              // Protection Law s.14ט(ב) asks a remote seller for a clear link
              // on the home page; the footer is on every page (Refs MEH-4467).
              { href: "/help/cancel", label: t("nav.footer.cancel_deal") },
              { href: "/privacy", label: t("nav.footer.privacy_short") },
              // MEH-867: IL IS 5568 — accessibility statement must be reachable
              // from the global footer.
              { href: "/accessibility", label: t("nav.footer.accessibility") },
              // The help page, next to «צרו קשר»: a question often has an
              // answer there already (Sapir 23/12/2026, Refs MEH-4467).
              { href: "/help", label: t("nav.footer.help") },
              // MEH-1312: "צרו קשר" — Sapir-approved ADR-024 exception (18/07),
              // contact is a top-3 expected footer utility link. MEH-2832: the
              // target is /contact, the site's one contact form (was /about#contact).
              { href: "/contact", label: t("nav.footer.contact") },
            ].map((link) => (
              <li key={link.href}>
                {/* MEH-1103: 11px → 13px (DESIGN.md interactive floor is 14px
                    default-16px; 13px is the footer-utility compromise Sapir
                    locked in the sweep spec) + min-h-touch inline-flex so the
                    tap target meets WCAG 2.5.5 without growing the visual bar
                    (the extra hit area is vertical padding, not layout). */}
                <Link prefetch={false}
                  href={link.href}
                  className="inline-flex items-center justify-center min-h-touch min-w-touch text-sm text-green-100 hover:text-white transition"
                >
                  {link.label}
                </Link>
              </li>
            ))}
            {/* MEH-3196: withdrawing cookie consent is as easy as giving it —
                a button (it opens the banner, it goes nowhere), styled as the
                links beside it. */}
            <li>
              <Pressable
                type="button"
                onClick={openCookieSettings}
                data-testid="footer-cookie-settings"
                className="inline-flex items-center justify-center min-h-touch min-w-touch text-sm text-green-100 hover:text-white transition"
              >
                {t("nav.footer.cookie_settings")}
              </Pressable>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
