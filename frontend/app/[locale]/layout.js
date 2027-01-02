// @ts-check
import { Suspense } from "react";
import { cacheLife } from "next/cache";
import "../globals.css";
import { FONT_VARIABLES } from "../fonts";
import { notFound } from "next/navigation";
import { NextIntlClientProvider, hasLocale } from "next-intl";
import { MotionConfig } from "framer-motion";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { AuthProvider } from "@/lib/auth-context";
import ForgetOnSignOut from "@/components/ForgetOnSignOut";
import NewWindowHint from "@/components/ui/NewWindowHint";
import SignInAgain from "@/components/auth/SignInAgain"; // MEH-4467
import { R2_IMAGE_HOST } from "@/lib/cloudinary"; // MEH-4443
import Header from "@/components/Header";
import VerifyBanner from "@/components/VerifyBanner";
import FooterSlot from "@/components/FooterSlot";
import BottomNav from "@/components/BottomNav";
import Toaster from "@/components/Toaster";
import ApiErrorCopyBridge from "@/components/ApiErrorCopyBridge";
import CookieBanner from "@/components/CookieBanner";
import { PREHYDRATION_FLAGS_SCRIPT } from "@/lib/prehydration-flags-inline";
import IosViewportPin from "@/components/IosViewportPin";
import FocusedFieldInView from "@/components/FocusedFieldInView";
import SmoothScrollProvider from "@/components/SmoothScrollProvider";
import NavigationProgress from "@/components/NavigationProgress";
import SlowLoadingNotice from "@/components/SlowLoadingNotice"; // MEH-4316
import CustomCursor from "@/components/CustomCursor";
import ChatWidgetLazy from "@/components/ChatWidgetLazy";
import InstallPrompt from "@/components/InstallPrompt";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import { PREHYDRATION_CAPTURE_SCRIPT } from "@/lib/prehydration-capture-inline";
import { CALL_LINK_WHILE_LOADING_SCRIPT } from "@/lib/call-link-while-loading-inline";
import { PREHYDRATION_TAP_SCRIPT } from "@/lib/prehydration-tap-inline";
import { REVEAL_GATE_SCRIPT } from "@/lib/reveal-gate-inline";
import { OLD_BROWSER_CLEAR_SCRIPT, OLD_BROWSER_MARK_SCRIPT } from "@/lib/old-browser-gate-inline";
import LanguageOffer from "@/components/LanguageOffer";
import OldBrowserNotice from "@/components/OldBrowserNotice";
import PolicyNotice from "@/components/PolicyNotice";
import PrehydrationInputReplay from "@/components/PrehydrationInputReplay";
import RevealReady from "@/components/RevealReady";
import BackFirstFrameMetric from "@/components/BackFirstFrameMetric";
import WebMcpTools from "@/components/WebMcpTools";
import PlaceNamesProvider from "@/components/i18n/PlaceNamesProvider";
import ClarityScript from "@/components/ClarityScript";
import SpeedInsightsRedacted from "@/components/SpeedInsightsRedacted";
import { israelToday } from "@/lib/israel-date";
import { env, SITE_URL } from "@/lib/env";
import { rootClientMessages } from "@/lib/client-messages";
import { BRAND_NAME, CANONICAL_SENTENCE, SITE_DESCRIPTION, brandNameFor } from "@/lib/constants";
import { routing } from "@/i18n/routing";
import {
  OG_LOCALE,
  OG_ALTERNATE_LOCALES,
} from "@/lib/i18n-seo";
import { COLOR } from "@/lib/color-tokens";
import { RENDER_TIME_META } from "@/lib/render-time";
import { uiNamesJson } from "@/lib/ui-names-list";
import { RenderTimeProvider } from "@/lib/use-israel-today";
import { placeNamesFor } from "@/lib/city-label-server";
import { getNavSupply } from "@/lib/listing-supply";
import { NavSupplyProvider } from "@/lib/nav-supply-context";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { DEFAULT_LOCALE, languageOf } from "@/i18n/languages";

// MEH-1831 / MEH-2029: the four brand typefaces are self-hosted from .woff2
// files committed in this repo, and the build makes no network request for
// them. The loader lives in app/fonts.js — next/font calls have to sit in a
// module of their own here, because Turbopack's SWC transform serialises their
// arguments statically and the declarations are long enough to bury this file.
// Read app/fonts.js before changing any font: it carries the ordering rule that
// keeps a fallback face from swallowing Hebrew, and the reason each weight
// repeats the same path.
// DO NOT add @font-face blocks for these families — next/font owns their
// hosting, and a hand-written face would resolve to a different file.

// MEH-2192: SITE_DESCRIPTION moved to lib/constants.js so the Organization
// JSON-LD node and this <meta name="description"> cannot drift apart. Same
// string, one owner.
const OG_IMAGE = `${SITE_URL}${siteOgImageUrl(DEFAULT_LOCALE)}`;

// MEH-476 PR 3b1: ACTIVE for all locale-stable routes (no headers() reads).
// PR 3b2: every public route has per-page generateMetadata; this layout-level
// metadata now functions only as fallback for routes without an override
// (auth chrome — /login, /register, etc — and the locale root /, /en).

// Base metadata shared across all locales. PR 3 (MEH-476) will translate
// title / description / OG content per locale — this PR is hreflang-only.
const BASE_METADATA = {
  metadataBase: new URL(SITE_URL),
  // MEH-2774: title, og/twitter titles and keywords are per locale in
  // generateMetadata (seo.site.*); the old SITE_TITLE copy here was always
  // overridden and is gone.
  description: SITE_DESCRIPTION,
  manifest: "/manifest.json",
  icons: {
    icon: [
      // MEH-2834: SVG first — crisp at every size; ICO + PNGs stay for
      // browsers that don't take an SVG favicon.
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon-192.png", type: "image/png", sizes: "192x192" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    type: "website",
    locale: "he_IL",
    // MEH-0000: NO `url` here. This object is what a page with no openGraph of
    // its own inherits, so a static url made every such page claim the Hebrew
    // HOME as its og:url — /en included. That is the same defect MEH-2853 fixed
    // for `title` two fields down; `url` was the one it missed. The locale's own
    // home url is set in generateMetadata below, which has the locale.
    siteName: BRAND_NAME,
    // MEH-3424 / ADR-043: a shared link carries the brand sentence; the
    // meta description above carries the descriptor. Different readers.
    description: CANONICAL_SENTENCE,
    images: [
      {
        url: OG_IMAGE,
        width: 1200,
        height: 630,
        // og:image:type — lets a crawler accept the image without sniffing it.
        type: "image/jpeg",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    description: CANONICAL_SENTENCE,
    images: [OG_IMAGE],
  },
  robots: {
    index: true,
    follow: true,
  },
  appleWebApp: {
    capable: true,
    // MEH-2427: "default" (opaque). black-translucent drew the iOS clock and
    // battery OVER the page in the home-screen app, and with no
    // viewport-fit=cover there is no safe-area inset for the sticky header to
    // step below them — it scrolled up under the status bar (Sapir, 27/10).
    // Turning on cover instead would make every env(safe-area-inset-bottom)
    // in the codebase non-zero at once; that wants a device pass of its own.
    statusBarStyle: "default",
    title: BRAND_NAME,
  },
  other: {
    "mobile-web-app-capable": "yes",
    // bulit-ai.com ownership check (Sapir 09/12): an invisible meta, chosen
    // over their footer badge so nothing on the page changes. Safe to remove
    // if we leave bulit.
    "bulit-verification": "47846360b9a54440",
  },
};

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo.site" });

  const title = t("title");
  const description = t("description");
  // MEH-1060 (SEO-11): locale-conditional OG/Twitter artwork.
  const ogImageUrl = `${SITE_URL}${siteOgImageUrl(locale)}`;

  // Self-referencing canonical per locale. Linear MEH-476 <spec> says
  // "canonical = he_url (canonical to default locale)" but that's incorrect
  // for multilingual SEO: pointing EN canonical to HE would consolidate EN
  // ranking signals into HE, defeating the purpose of hreflang. Self-canonical
  // + hreflang is Google's documented best practice for multilingual sites.
  //
  // MEH-476 PR 3b2: layout's alternates is the FALLBACK for routes without
  // their own override. The 17 public routes in PR 3b2 scope all set their
  // own alternates (per-page URLs), which shallow-merge to replace these
  // root values. Routes still relying on this fallback: /, /en (locale
  // roots), /login, /register, /favorites, /settings,
  // /reset-password, /verify-email. (/search is a redirect since MEH-819.) (MEH-1555 removed /upgrade from this
  // list along with the route.) SEO impact on those is minimal — most
  // are auth chrome, not SEO surfaces.
  //
  // MEH-4380 (supersedes Q6): openGraph.siteName + appleWebApp.title follow
  // the locale — «Mehamakor» on /en/*, «מהמקור» on /he (Sapir 06/12). Per-locale
  // title / description / og / twitter content comes from seo.site.* keys.
  return {
    ...BASE_METADATA,
    title: {
      default: title,
      // MEH-2780: /en pages end in the Latin brand, as seo.site.title does.
      template: `%s | ${brandNameFor(locale)}`,
    },
    description,
    keywords: [...t.raw("keywords"), BRAND_NAME],
    openGraph: {
      ...BASE_METADATA.openGraph,
      // MEH-4605: no og:url here. Next merges metadata per field, so a url on
      // this shared object became the og:url of every page that set none of
      // its own: a surprise bag, a story, a guide all told crawlers they were
      // the home page. Each page names its own url; the home page does so in
      // app/[locale]/page.js.
      siteName: brandNameFor(locale),
      // MEH-2853: no og title here either. A page that sets no openGraph of
      // its own inherits this object, and a title in it made the page's
      // og:title the home title. Without it Next fills og:title from the
      // page's own (templated) title (resolve-metadata.js inheritFromMetadata),
      // and twitter:title follows og:title (see below). On the home page
      // seo.site.title === og_title (he and en), so its card is unchanged.
      description: t("og_description"),
      locale: OG_LOCALE[locale],
      alternateLocale: OG_ALTERNATE_LOCALES.filter((l) => l !== OG_LOCALE[locale]),
      images: [
        {
          ...BASE_METADATA.openGraph.images[0],
          url: ogImageUrl,
          alt: title,
        },
      ],
    },
    twitter: {
      ...BASE_METADATA.twitter,
      // MEH-2853: NO twitter title here. Every page that sets no `twitter` of
      // its own inherits this object; with a title in it, Next keeps it and
      // never fills twitter:title from the page's og:title
      // (next/dist/lib/metadata/resolve-metadata.js postProcessMetadata,
      // `hasTwTitle`), so ~20 pages shared the home title. Without it Next
      // fills twitter:title from og:title (itself from the page title) on
      // every page — on the home page too, where seo.site.title === og_title
      // === twitter_title (he and en), so the home card is unchanged.
      description: t("twitter_description"),
      images: [ogImageUrl],
    },
    // MEH-4605: no alternates either, for the same reason: the home canonical
    // leaked to every page without its own. No canonical beats a wrong one.
    // MEH-4380: the home-screen app name on /en is the Latin brand, and an
    // /en install reads the English manifest.
    appleWebApp: { ...BASE_METADATA.appleWebApp, title: brandNameFor(locale) },
    manifest: languageOf(locale).manifest,
  };
}

export const viewport = {
  themeColor: COLOR.primary,
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

const CLARITY_PROJECT_ID = env.NEXT_PUBLIC_CLARITY_PROJECT_ID;

export default async function LocaleLayout({ children, params }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    // MEH-2878 under cacheComponents (MEH-3987): a first segment that is not
    // a locale is a scanner's dotted path (/wp-login.php skips the
    // middleware). `dynamicParams = false` used to refuse it unrendered; that
    // export is not supported any more, so the 404 comes from here: a real
    // 404 status, Next's plain page, kept for 60 s per path.
    // DO NOT put `await connection()` before it to keep it out of the cache:
    // the response then starts with the prerendered shell and the status
    // becomes 200 (measured 01/12).
    notFound();
  }
  setRequestLocale(locale);
  // MEH-4467: four independent reads, started together; the render time is
  // read once and reused for the <meta>, the provider and the footer year.
  // Each call stays in the scope it was in (setRequestLocale is above).
  const [tSweep, navSupply, messages, renderedAt] = await Promise.all([
    getTranslations({ locale, namespace: "sweep_tail.layout" }),
    // MEH-4060: which conditional nav links exist («אירועים», «חוויות»,
    // «הזדמנויות») is the same for every visitor, so it is read here and
    // drawn into the HTML. Before, each nav asked from the browser and the
    // link landed seconds after the page. Cached an hour, like this layout.
    // DO NOT read anything personal here (cookies, headers): every page
    // under this layout would become dynamic.
    cachedNavSupply(),
    getMessages(),
    renderTimeIso(),
  ]);

  // MEH-476 PR 3b2: the JSX <link rel="alternate"> fallback block that
  // PR 3b1 left behind has been removed. All 17 public routes now emit
  // their own per-page hreflang via generateMetadata.alternates. The
  // layout's own generateMetadata.alternates above provides the root-URL
  // fallback signal for any route that doesn't override (auth chrome).
  const dir = languageOf(locale).dir;

  return (
    // suppressHydrationWarning: PREHYDRATION_FLAGS_SCRIPT adds data-* flags to
    // <html> before React hydrates it (MEH-2233). It covers <html>'s own
    // attributes only, not its children.
    <html lang={locale} dir={dir} className={FONT_VARIABLES} suppressHydrationWarning>
      <head>
        {/* A phone too old to read our scripts keeps the flag and sees
            OldBrowserNotice. Two scripts on purpose: see the lib's header. */}
        <script dangerouslySetInnerHTML={{ __html: OLD_BROWSER_MARK_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: OLD_BROWSER_CLEAR_SCRIPT }} />
        {/* MEH-2233: localStorage facts on <html> before the first paint, so
            the cookie banner and the login form can be in the server HTML. */}
        <script dangerouslySetInnerHTML={{ __html: PREHYDRATION_FLAGS_SCRIPT }} />
        {/* MEH-3164: records text typed before React hydrates, from the first
            byte. Must run before any chunk, so it is inline and first in
            <head>; PrehydrationInputReplay (end of <body>) replays it. */}
        <script dangerouslySetInnerHTML={{ __html: PREHYDRATION_CAPTURE_SCRIPT }} />
        {/* MEH-4300: a tap on a phone number while the page is still arriving
            waits for its end; the browser would drop the rest of the page. */}
        <script dangerouslySetInnerHTML={{ __html: CALL_LINK_WHILE_LOADING_SCRIPT }} />
        {/* MEH-4135: FadeInSection blocks are hidden for their reveal only
            once this has set data-reveal; no JS = every block visible. */}
        <script dangerouslySetInnerHTML={{ __html: REVEAL_GATE_SCRIPT }} />
        {/* MEH-4467: a tap on a marked button (a business photo) before React
            runs is kept and pressed once the button works. */}
        <script dangerouslySetInnerHTML={{ __html: PREHYDRATION_TAP_SCRIPT }} />
        {/* MEH-3861: when the server rendered this HTML. A component that
            draws by the Israel day (lib/use-israel-today.js) hydrates with
            this moment, so a page cached before midnight and opened after it
            hydrates cleanly and then moves to the visitor's day. */}
        <meta name={RENDER_TIME_META} content={renderedAt} />
        {/* MEH-4467: which quoted words are names of buttons, for the texts a
            browser draws (lib/ui-names-list.browser.js). Data, not a script. */}
        <script id="ui-names" type="application/json" dangerouslySetInnerHTML={{ __html: uiNamesJson(locale) }} />
        {/* MEH-1831: the fonts.googleapis/gstatic preconnects and the Google
            Fonts stylesheet that used to sit here are gone — next/font serves
            every family from our own origin, so there is nothing left to
            preconnect to. */}
        {/* MEH-1834: res.cloudinary.com serves every producer photo, including
            the LCP image on the home grid and producer pages — it had no
            preconnect while unsplash and the three OSM shards did. */}
        {/* MEH-4190: most photos now come from our R2 copies. */}
        <link rel="preconnect" href={R2_IMAGE_HOST} crossOrigin="anonymous" />
        <link rel="preconnect" href="https://res.cloudinary.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://images.unsplash.com" crossOrigin="anonymous" />
        {/* MEH-2861: no preconnect to the OSM tile host here. It was added for a
            home mini-map above the fold (MEH-604); that map now sits ~2,700px
            down and loads on scroll (MEH-2747, MEH-2850), so on most visits the
            handshake expired unused — on every page of the site.
            DO NOT add it back in the layout; a page that draws a map at once
            (/map) can declare its own. */}
      </head>
      {/* MEH-1775: `pb-20 md:pb-0` reserved room for the BottomNav band and for
          NOTHING else, so the cookie banner — which floats in its own band
          starting ABOVE that one (CookieBanner.jsx — MEH-1950: bottom derives
          from --bottom-nav-clearance + 8px, ≈ safe-area+80px at default height)
          — covered whatever in-flow content sat at the end of the scroll. On
          /register/producer step 2 that was the «הבא» button: a WCAG 2.2 AA
          failure (SC 2.4.11, W3C failure F110), not a cosmetic one.
          `--bottom-inset` (globals.css, under `html`) now owns that sum. It
          still evaluates to exactly 5rem when the banner is absent, which is
          what the old class said — so this is a superset, not a re-spacing. */}
      <body className="font-body-md bg-background text-text min-h-svh flex flex-col pb-[var(--bottom-inset)]">
        {/* eslint-disable-next-line design-system/no-html-anchor -- in-page skip link to #main-content; ui/Link is for pages and ui/ExternalLink for leaving the site, an in-page anchor stays <a> (ui/ExternalLink doc) */}
        <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:start-2 focus:z-skip-link focus:bg-primary focus:text-white focus:px-4 focus:py-2 focus:rounded-lg">
          {tSweep("skip_to_main")}
        </a>
        <OldBrowserNotice title={tSweep("old_browser_title")} body={tSweep("old_browser_body")} />
        {/* MEH-2233: not the whole catalog — admin/dashboard/server-only
            namespaces stay out of every page's payload (lib/client-messages.js). */}
        <NextIntlClientProvider messages={rootClientMessages(messages)}>
          {/* MEH-3987: the cached render time, for every component that draws
              by the Israel day. Without it a client component reads the clock
              while the page is prerendered and Next leaves it out of the HTML. */}
          <RenderTimeProvider at={renderedAt}>
          {/* MEH-4467: town names in English on /en; null on /he, which pays nothing. */}
          <PlaceNamesProvider names={placeNamesFor(locale)}>
          <AuthProvider>
            <NavSupplyProvider supply={navSupply}>
              <SmoothScrollProvider>
                {/* MEH-788: global reduced-motion off-switch for ALL
                    framer-motion (FadeInSection scroll-reveals, home hero/grid,
                    etc.). reducedMotion="user" makes framer honor
                    prefers-reduced-motion — its default is "never", which is why
                    motion previously ignored the OS setting. CSS-driven motion
                    (hover transitions, marquee, kenburns) is covered by the
                    global @media block in globals.css. */}
                <MotionConfig reducedMotion="user">
                {/* MEH-2109: no route loading.js any more, so this bar is the sign a click worked. */}
                <NavigationProgress />
                <LanguageOffer />
                <Header />
                {/* MEH-731: verify banner relocated out of the sticky <header>
                    to the top of <main> so the floating navbar pill stays pure
                    on the homepage. Still shows on every page + when scrolled. */}
                {/* MEH-735: tabIndex=-1 + focus:outline-none make <main> a
                    programmatic focus target for the skip-to-content link
                    (layout.js:199) without a full-width focus ring. */}
                {/* MEH-3343: min-h-svh — the footer never starts inside the
                    first screen. While a page streams or hydrates its main is
                    short, the footer sat in view, and when the content arrived
                    it jumped below the fold: 1.58 CLS on a business page
                    (phone), 0.53 on /login. MEH-2754 did the same for the
                    route loading boundary; this covers every other stage. */}
                <main id="main-content" tabIndex={-1} className="flex-1 min-h-svh focus:outline-none"><PolicyNotice t={tSweep} today={israelToday(new Date(renderedAt))} /><VerifyBanner /><ForgetOnSignOut>{children}</ForgetOnSignOut></main>
                <FooterSlot year={israelYearOf(renderedAt)} />
                <BottomNav />
                <Toaster />
                <SlowLoadingNotice />
                <SignInAgain />
                <ApiErrorCopyBridge />
                <NewWindowHint />
                <CookieBanner />
                <CustomCursor />
                <ForgetOnSignOut><Suspense fallback={null}><ChatWidgetLazy /></Suspense></ForgetOnSignOut>
                <InstallPrompt />
                <ServiceWorkerRegister />
                {/* iOS drift pin: iOS 26 Safari fixed-bottom drift compensation (publishes --vv-shift for .vv-pin layers). */}
                <IosViewportPin />
                <FocusedFieldInView />
                {/* MEH-4135: the app hydrated, so the head gate keeps data-reveal. */}
                <RevealReady />
                {/* MEH-4167: «Back to first frame» field metric (PostHog back_first_frame). */}
                <BackFirstFrameMetric />
                {/* MEH-2602: last on purpose — sibling effects run in tree order, so every field above has hydrated when this one runs. Replays text typed before hydration. */}
                <PrehydrationInputReplay />
                </MotionConfig>
              </SmoothScrollProvider>
            </NavSupplyProvider>
          </AuthProvider>
          </PlaceNamesProvider>
          </RenderTimeProvider>
        </NextIntlClientProvider>
        {CLARITY_PROJECT_ID && <ClarityScript projectId={CLARITY_PROJECT_ID} />}
        <SpeedInsightsRedacted />
        {/* MEH-2109: the site search as a WebMCP tool for in-browser agents. */}
        <WebMcpTools />
      </body>
    </html>
  );
}


// MEH-3987: the render time is cached with the shell (`renderTimeIso`); a
// prerender under cacheComponents may not read the clock on its own.
/** @param {string} iso */
function israelYearOf(iso) {
  return Number(israelToday(new Date(iso)).slice(0, 4));
}

// MEH-3987: with cacheComponents a fetch is cached only inside "use cache",
// so the hour this read was cached for (MEH-4060) is declared here. An answer
// with an unknown in it (the backend did not answer) is refreshed after a
// minute instead, so one bad moment does not hide a link's first frame for an
// hour. The browser hook still reads for itself either way.
// Refreshed every hour, and an old copy may be served for a year while the
// refresh runs: the pages under this layout had `expire` of a year before
// cacheComponents, and the built-in "hours" profile drops a copy after a day,
// which on a quiet site makes the next visitor wait for a full render.
const HOURLY = { stale: 300, revalidate: 3600, expire: 31536000 };

async function cachedNavSupply() {
  "use cache";
  const supply = await getNavSupply();
  const hasUnknown = Object.values(supply).some((v) => v === null);
  cacheLife(hasUnknown ? { stale: 60, revalidate: 60, expire: 3600 } : HOURLY);
  return supply;
}

async function renderTimeIso() {
  "use cache";
  cacheLife(HOURLY);
  return new Date().toISOString();
}
