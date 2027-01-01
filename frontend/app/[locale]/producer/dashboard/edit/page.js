// @ts-check
"use client";

/**
 * Module:   producer/dashboard/edit/page
 * Purpose:  עריכה tab of the producer dashboard hub (MEH-964 Phase 1, chunk
 *           1A). Hosts the owner-facing edit forms relocated VERBATIM off the
 *           Overview: AI bio, custom WhatsApp questions, contact channels; plus
 *           the self-service editors added later: categories, gallery images,
 *           and map location (gated on has_physical_location).
 * Touches:  GET /producers/me (read); PUT /producers/me + POST
 *           /producers/me/bio/generate (writes, inside the cards).
 * Does NOT: consolidate with /settings — that is Phase 2. The card bodies
 *           below are byte-identical to their prior definitions in
 *           producer/dashboard/page.js (relocate-don't-rewrite); only the
 *           host page wrapper + fetch are new.
 * Related:  app/[locale]/producer/dashboard/DashboardLayoutClient.jsx (tab nav + UX gate);
 *           app/[locale]/producer/dashboard/page.js (סקירה — prior home of
 *           these cards, MEH-56 / MEH-210 / MEH-296).
 * History:  MEH-964 (relocation, chunk 1A); edit-tab editor series —
 *           categories (chunk A), gallery images (chunk B), gated map location
 *           via AddressSearch (chunk C); polish + test backfill (fetch-error on
 *           GET /categories, cloudinary thumbnails, component tests);
 *           MEH-1157 — locale-aware login redirect + 401 handling on the
 *           /producers/me fetch (no half-alive tab); BioPanelCard moved to
 *           cards.jsx for test export (MEH-1119 pattern);
 *           MEH-1158 — accordion headers gained content previews (thumbs /
 *           chips / first line / channel glyph) built from the same fetched
 *           profile, via EditAccordionCard's additive `preview` prop;
 *           MEH-1408 — hub-and-spoke: the flat accordion list became a hub of
 *           group tiles (?group=…; 4 at launch, 5 since MEH-2433), shell-only — every card stays MOUNTED
 *           (hidden-toggle at the group level) so unsaved state + the MEH-1100
 *           aggregate survive hub↔group nav; card bodies are untouched.
 *
 * Auth: producer-role guard via useAuth() — kept per-page until Phase 2.
 * RTL: logical properties only — see .claude/rules/rtl.md.
 */

import CoverageCtaToggle from "@/components/dashboard/CoverageCtaToggle";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
// MEH-1157: locale-aware router — push("/login") lands on /{locale}/login
// instead of dropping an /en session onto the default-locale page.
// MEH-1408: usePathname feeds router.push({pathname, query:{group}}) for the
// hub↔group nav; useSearchParams (next/navigation) reads the active ?group.
import { useRouter, usePathname, Link } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { categoryLabel } from "@/lib/category-label";
import CityName from "@/components/i18n/CityName";
import { BADGE_CONFIG } from "@/lib/badges";
import { useBadgeCopy } from "@/lib/use-badge-copy";
import { CHANNEL_ICONS } from "@/lib/channel-icons"; // MEH-1158: header previews
// ArrowRight — the "back to all sections" arrow, as in ui/BackLink: it points
// back in Hebrew, and ltr:rotate-180 turns it for English.
// (X dropped — unused since MEH-1157 moved BioPanelCard to cards.jsx.
//  MapPin dropped MEH-2058 — its only use was the deleted "location" header preview.)
import {
  Warning,
  ArrowRight,
} from "@phosphor-icons/react";
import api from "@/lib/api";
import { hasWorkshops } from "@/lib/submission-gate"; // MEH-4467
import { infoRowsOf } from "@/app/[locale]/producer/[id]/lib/info-rows";
import useIsraelToday from "@/lib/use-israel-today";
import { useAuth } from "@/lib/auth-context";
import EditAccordionCard, {
  EditAccordionKindContext,
  PreviewThumbs,
  PreviewChips,
} from "@/components/EditAccordionCard";
import EditHubCard from "@/components/EditHubCard";
import PageTitle from "@/components/ui/PageTitle";
import Heading from "@/components/ui/Heading";
import ProductsSection from "@/components/ProductsSection";
import PageFillPanel from "@/components/PageFillPanel"; // MEH-3483
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import LocationsEditor from "@/components/dashboard/edit/LocationsEditor";
import GoogleProfileHubTile from "@/components/dashboard/google-profile/GoogleProfileHubTile";
import { DescriptionCard, OwnerStoryCard, CategoriesCard, ImagesCard, LogoCard, VideoCard, PricingCard, DeliveryCard, LicenseCard, KashrutCard, SupervisorCard, CertBadgesCard, BusinessNameCard, ViewOnPageLink } from "./cards";
import { licenseMissingForProfile } from "@/lib/license-required-categories";
import OrganizerCityCard from "./OrganizerCityCard";
// MEH-2729: one «תגים» card holds the dietary scope (MEH-1508) and grass_fed
// (MEH-1851) sections; future tags go inside it (own file — cards.jsx is >1600 lines).
import TagsCard, { activeTagCount } from "./TagsCard";
// «עסק של מילואימניקים» (MEH-2693): owner-declared reservist_owned (own file, same reason).
import ReservistOwnedCard from "./ReservistOwnedCard";
// MEH-1544: weekly order-acceptance window (own file, same reason as above —
// imported directly rather than via a cards.jsx passthrough wrapper).
import HoursCard from "./HoursCard";
// MEH-2264: per-date overrides above the weekly window (own file, same reason).
// MEH-3035 chunk 2: «איך משלמים לעסק?» (producers.payment_info).
import PaymentInfoEditor from "@/components/dashboard/edit/PaymentInfoEditor";
import { paymentAnswer } from "@/lib/payment-info";
import { upcomingSpecialCount } from "@/lib/special-hours";
import { hasLiveKashrutBadge, kashrutLapsed } from "@/lib/kashrut-lapsed"; // MEH-2572
import { isDefaultDescription } from "@/lib/producer-completeness";
// MEH-2155: same resolution the public page runs, so the card can show the
// live list instead of an empty state that contradicts it.
import { resolveProducerQuestions } from "@/lib/resolved-questions";
import { resolveStoreHours } from "@/lib/hours";

// MEH-2262: the anchor registry moved to lib/dashboard-edit-anchors.js so a
// test can import it — a card missing from one of its three maps is
// unreachable by deep link and fails silently. Same objects, same behaviour;
// GROUP_MEMBERS stays here because it drives the hub's completion count.
import {
  ANCHOR_TO_KEY,
  PRODUCT_PHOTOS_HASH,
  KEY_TO_ANCHOR,
  KEY_TO_GROUP,
  OPEN_KEY_FOR,
} from "@/lib/dashboard-edit-anchors";
import { CustomQuestionsCard } from "./cards/CustomQuestionsCard";
import { FaqCard } from "./cards/FaqCard"; // MEH-3506
import { autoOpenKeyFor } from "@/lib/edit-auto-open"; // MEH-3762
import { ContactChannelsCard, METHOD_FIELD } from "./cards/ContactChannelsCard";
import Pressable from "@/components/ui/Pressable";
import { useOwnerPageUpdated } from "@/lib/owner-page-updated"; // MEH-3902
import useTextOffers from "@/hooks/useTextOffers"; // MEH-2572
import { discountSharePage } from "@/lib/discount-share"; // MEH-4896
import useReloadCards, { withLiveLocations } from "@/hooks/useReloadCards"; // MEH-2572
import { useLatestRef } from "@/lib/use-latest-ref";
import ProfileNotReady from "./ProfileNotReady";
import { scrollBehavior } from "@/lib/reduced-motion";
import MarkedText from "@/components/ui/MarkedText";

// MEH-1408: hub-and-spoke group layer OVER the existing accordion. The card
// keys and anchor contract above are UNCHANGED — this only assigns each card to
// a group (4 groups until MEH-2433, 5 since). Membership per the 21/07 SYNC
// (Phase 0 STOP-a resolution): delivery → location; license + kashrut → the
// one unified "trust" card. The SYNC also put pricing in profile; MEH-2433
// moved it, with products, to the "products" group.
// MEH-2142: the 21/07 SYNC also assigned `hours` to the location group. That
// card no longer exists — store hours became a per-location fact — so the
// membership line above is written as it stands TODAY rather than as the SYNC
// recorded it. Noted rather than left contradicting the registries below,
// which is what a reader checks it against.
// MEH-2433 (owner-dashboard audit 27/10, finding 12): five groups, in this
// order — העסק · מוצרים ומחירים · מיקום, משלוחים ושעות · קשר · רישיון וכשרות.
// "products" is new; the other four keys are unchanged because they are URL
// values (?group=…) that links and tests already use. This array is the hub's
// tile order.
const GROUP_KEYS = ["profile", "products", "location", "contact", "trust"];
// MEH-2460: an organizer (kind='organizer', ADR-036) sells nothing — no
// products, no location / delivery, no license or kashrut. Profile + contact.
const ORGANIZER_GROUP_KEYS = ["profile", "contact"];

// Ordered member card keys per group — for the hub completion count + the
// next-step marker placement.
const GROUP_MEMBERS = {
  profile: ["images", "categories", "bio", "ownerStory"],
  // MEH-2433: offer and the declared tags (MEH-2729: one `tags` card, was
  // dietaryScope + grassFed) are deliberately NOT members — all are opt-in,
  // and the orderWindow note below says why opt-in fields stay out of the
  // "{done}/{total}" count.
  products: ["products", "pricing"],
  trust: ["license", "kashrut"],
  // MEH-1544: `orderWindow` is deliberately NOT a member. Membership drives the
  // hub's "{done}/{total}" completion count, and the order window is an opt-in
  // field — counting it would show every existing business as 2/4 instead of
  // 2/3 and nudge them to maintain hours they never asked for (the exact
  // GBP-staleness risk the ticket cites). It still belongs to the location
  // group via KEY_TO_GROUP, so #order-window deep-links resolve normally
  // (MEH-3790: to its section inside the «שעות» card).
  // MEH-2058: "location" was a member of this group before its card (the
  // duplicate "מיקום על המפה" editor) was deleted — LocationsEditor is now
  // the group's only location-writing surface and isn't tracked here (see
  // MEH-1544's note above for why an opt-in-shaped field stays out of the count).
  // MEH-2142: `hours` was a member until its card was removed — a member with
  // no card would make the group permanently incompletable.
  // MEH-2930: store hours count again, through the locations card — the place
  // they live since MEH-2142 — so this tile and the completeness checklist
  // («שעות פתיחה») judge hours with the same resolveStoreHours and can no
  // longer read «1 מתוך 1» beside «חסר».
  location: ["delivery", "locations"],
  contact: ["contact", "questions"],
};

// MEH-1920: card keys whose MEH-1158 preview is fixed-shape enough to enter a
// HUB TILE. The per-card accordion header is unaffected — it owns a full row and
// still shows every preview below.
//
// A hub tile packs its preview nodes into ONE narrow flex row
// (EditHubCard.jsx:52-58 — `flex items-center gap-2 overflow-hidden`, each node
// wrapped in `min-w-0`), and every chip carries `truncate`, whose
// `overflow: hidden` zeroes a flex item's automatic minimum size. So a node
// holding unbounded owner prose does not merely clip itself — it shrinks the
// structured chips beside it to a single glyph. Measured in Chromium at 375px
// with only the free-text node as the variable: category chips 58px→33px and
// 49px→30px, rendering as "ת…" / "ט…" beside a clipped description. Free text
// never enters a preview (GOV.UK / NHS summary-list pattern).
//
// Allowlist, not denylist: a card key added later stays out of the hub until its
// preview is shown to be short and fixed-shape. Keys with no preview node at all
// (kashrut / delivery / questions / ownerStory) are already filtered by
// the `previews[k]` check below and are deliberately absent here.
const HUB_PREVIEW_KEYS = new Set([
  "images", // PreviewThumbs — fixed 40px squares
  "categories", // PreviewChips — closed vocabulary, capped at 3 (MEH-1297)
  "license", // "רישיון ✓" chip (MEH-1258, MEH-2430)
  "contact", // channel glyph + channel label
]);

// MEH-1408: thin Suspense wrapper — EditPageInner reads useSearchParams (the
// active ?group), which requires a Suspense boundary at build (Next CSR-bailout
// rule; mirrors the ProducersClient pattern). The page renders null until auth
// resolves anyway, so a null fallback is invisible.
export default function ProducerDashboardEditPage() {
  return (
    <Suspense fallback={null}>
      <EditPageInner />
    </Suspense>
  );
}

function EditPageInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // MEH-1408: the active group (hub when absent/unknown). Normalized so a bad
  // ?group value falls back to the hub instead of hiding every view.
  const rawGroup = searchParams.get("group");
  const group = GROUP_KEYS.includes(rawGroup) ? rawGroup : null;
  const t = useTranslations("dashboard.producer");
  const tRoot = useTranslations();
  // MEH-1116: accordion titles + one-line status summaries.
  const tAcc = useTranslations("dashboard.producer.edit_accordion");
  const tExtraHours = useTranslations("producer.extra_hours");
  const reservistBadge = useBadgeCopy()(BADGE_CONFIG.reservist_owned);
  // MEH-2155: the public renderer's namespace — the accordion summary resolves
  // the live question list, and must feed the resolver the same label strings
  // WhatsAppQuestionChips does (lib/resolved-questions.js explains why).
  const tChips = useTranslations("whatsapp.question_chips");
  // MEH-1872: business-name change-request card.
  const tName = useTranslations("dashboard.producer.name_change");
  const tProducts = useTranslations("settings.products");
  const tLoc = useTranslations("settings.locations");
  const today = useIsraelToday();
  const tStands = useTranslations("market_stands"); // MEH-4423
  const { user, loading: authLoading } = useAuth();
  const [profile, setProfile] = useState(null);
  // A failed first read says so, with «נסו שוב». It used to stay on the grey
  // loading shapes for good.
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // MEH-3788: «ספרו לנו על העסק» is for a page that is still empty (no
  // description, or the registration placeholder); after that the writer
  // inside «תיאור העסק» is the one entry. Latched: a save from the panel
  // fills the description, and the panel stays until the next visit so the
  // owner sees her save land instead of the panel vanishing under her.
  const [fillLatched, setFillLatched] = useState(false);
  const fillDesc = (profile?.description || "").trim();
  const pageEmpty = Boolean(profile) && (!fillDesc || isDefaultDescription(fillDesc));
  // Read in the same render as the profile, so the panel does not pop in a
  // commit later and push the tiles down; the latch only keeps it there.
  const showFill = fillLatched || pageEmpty;
  // Set during render, not in an effect (eslint set-state-in-effect ratchet).
  if (pageEmpty && !fillLatched) setFillLatched(true);

  // MEH-1116: accordion state — one card open at a time, all collapsed on load.
  const [openKey, setOpenKey] = useState(null);
  const toggleKey = useCallback(
    (key) => setOpenKey((k) => (k === key ? null : key)),
    []
  );

  // MEH-1408: hub↔group navigation. push (NOT replace — MEH-1084) with
  // scroll:false so mobile Back from a group returns to the hub, and the
  // back-link push does the same. These are <button> actions (not <a>), so the
  // MEH-1100 nav guard doesn't fire — correct, since every card stays mounted
  // across hub↔group and no unsaved work is lost.
  const enterGroup = useCallback(
    (g) => router.push({ pathname, query: { group: g } }, { scroll: false }),
    [router, pathname]
  );
  const backToHub = useCallback(
    () => router.push({ pathname }, { scroll: false }),
    [router, pathname]
  );

  // MEH-1408: carries the target card key across a group switch (router.push is
  // async — the anchor scroll must run after the new group re-renders). Set by
  // the hash/jump resolvers, drained by the group-change effect below.
  const pendingAnchorRef = useRef(null);
  // MEH-1408: fresh `group` for the hash resolver, whose effect deliberately
  // does NOT depend on `group` (so a group change never re-reads a stale hash
  // and bounces back into the group — the "back to hub" trap).
  const groupRef = useLatestRef(group);
  // Live product count for the products summary: seeded from the page profile
  // (/producers/me joins products), then kept live by ProductsSection's
  // onCountChange as the owner adds/removes inside the card.
  const [productsCount, setProductsCount] = useState(null);
  // MEH-2937: LocationsEditor reports its live list here (null until it loads).
  const [liveLocations, setLiveLocations] = useState(null);
  const [locationsFailed, setLocationsFailed] = useState(false);
  const [locationsRefresh, setLocationsRefresh] = useState(0); // MEH-3790
  const rereadLocations = () => setLocationsRefresh((n) => n + 1);

  // MEH-2207: the LIVE primary contact channel, as selected in the contact
  // card's form — not the saved value. Seeded from the profile so the notice
  // below is correct on first paint, then kept live by ContactChannelsCard's
  // onMethodChange. It has to be the form value, because the case worth
  // warning about is the owner who switches her channel away from WhatsApp
  // and, in that same session, opens the questions card to see what happened
  // to the five questions she wrote. Reading the saved value would show her
  // the warning only after she saves — i.e. after the surprise.
  // Same shape as the productsCount lift above: profile-seeded, child-updated.
  const [liveContactMethod, setLiveContactMethod] = useState(
    () => profile?.primary_contact_method || "whatsapp"
  );

  // MEH-1100: page-level unsaved-changes signal. Each card reports its own
  // (pre-existing) dirty flag up via reportDirty(key, bool); the page only
  // aggregates — no card save logic changes.
  const [dirtyMap, setDirtyMap] = useState({});
  // MEH-3483: bumped after «ספרו לנו על העסק» saves, so every card reseeds.
  const [fillKey, setFillKey] = useState(0);
  const [productsKey, setProductsKey] = useState(0);
  const [photosAsked, setPhotosAsked] = useState(false); // MEH-4467: came by #product-photos
  const reportDirty = useCallback((key, isDirty) => {
    setDirtyMap((m) =>
      Boolean(m[key]) === Boolean(isDirty) ? m : { ...m, [key]: isDirty }
    );
  }, []);
  const anyDirty = Object.values(dirtyMap).some(Boolean);

  // MEH-1237: jump from an unsaved-banner card name to its accordion — reuses
  // the exact open+scroll path the URL-hash deep link uses below (setOpenKey +
  // KEY_TO_ANCHOR scrollIntoView), so there is one navigation mechanism.
  // MEH-1408: a dirty card may sit in a non-active group — switch to its group
  // first (via the pendingAnchorRef relay the hash effect drains after the
  // re-render), otherwise open+scroll straight away.
  const jumpToCard = useCallback(
    (key) => {
      const g = KEY_TO_GROUP[key];
      setOpenKey(OPEN_KEY_FOR(key));
      if (g && g !== group) {
        pendingAnchorRef.current = key;
        enterGroup(g);
        return;
      }
      requestAnimationFrame(() => {
        document
          .getElementById(KEY_TO_ANCHOR[key])
          ?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
      });
    },
    [group, enterGroup]
  );

  // MEH-4590: delivery rows a catalog import read («משלוח לגדרה 35») wait in
  // the delivery card, which fills its form from them; the owner saves there.
  const [catalogDelivery, setCatalogDelivery] = useState(null);
  const takeCatalogDelivery = useCallback(
    (rows) => setCatalogDelivery((c) => ({ id: (c?.id ?? 0) + 1, rows })),
    []
  );
  const openDelivery = useCallback(() => jumpToCard("delivery"), [jumpToCard]);

  // MEH-3902: the dashboard assistant saved fields — read the business again,
  // as the «ספרו לנו על העסק» panel's onSaved does below.
  const reloadCards = useReloadCards({ anyDirty, setProfile, rereadLocations, setFillKey });
  useOwnerPageUpdated(() => { reloadCards(); });
  // Here, above the cards' key, so the offers outlive the reseed an accept makes.
  const textOffers = useTextOffers(withLiveLocations(profile, liveLocations), reloadCards);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") {
      router.push("/login");
      return;
    }
    api
      .get("/producers/me")
      .then((r) => setProfile(r.data))
      .catch((err) => {
        // MEH-1157: a 401 here means the session died between the context
        // boot and this fetch (stale context user). Redirect like the auth
        // gate above instead of parking the tab on the loading text forever.
        if (err?.response?.status === 401) {
          router.push("/login");
        } else {
          // The open cards, and what is typed in them, stay on a later failed read.
          setLoadFailed(true);
        }
      });
  }, [user, authLoading, router, loadAttempt]);

  // MEH-1100: the refresh / tab-close prompt and the in-app link confirm,
  // while any card is dirty. MEH-3785 moved both into a hook the offer page
  // shares.
  useUnsavedGuard(anyDirty, t("unsaved_guard.confirm"));

  // MEH-1116 + MEH-1408: URL-hash deep link — #<anchor> auto-selects the card's
  // GROUP, expands the card, and scrolls to it; on load (once the profile has
  // rendered) and on every hashchange. The anchor→group mapping is derived from
  // KEY_TO_GROUP, so the MEH-1106 checklist deep links (#bio, #products…) keep
  // working with zero change on the sender side. Unknown hashes are ignored;
  // #location on a delivery-only profile (card not mounted) is a silent no-op.
  // Deps deliberately EXCLUDE `group` (reads groupRef instead): a group change
  // must NOT re-run this and re-resolve a stale hash — that bounced "back to
  // all sections" straight back into the group. MEH-3506: nor may a save do it
  // (it changes `profile`): a hash is followed once, and again only on a click.
  const followedHashRef = useRef(/** @type {string | null} */ (null));
  useEffect(() => {
    if (!profile) return;
    const applyHash = () => {
      followedHashRef.current = window.location.hash;
      const key = ANCHOR_TO_KEY[window.location.hash.replace(/^#/, "")];
      if (!key) return;
      if (window.location.hash === PRODUCT_PHOTOS_HASH) setPhotosAsked(true);
      const g = KEY_TO_GROUP[key];
      // MEH-2460: a deep link into a group an organizer never sees (#products,
      // #license) stays on the hub — no hidden group in the URL, no openKey on
      // a card she cannot reach.
      if (profile.kind === "organizer" && g && !ORGANIZER_GROUP_KEYS.includes(g)) return;
      // Deep link arriving outside its group → switch first (replace, so the
      // link doesn't leave a hub entry in history); the group-change effect
      // below opens + scrolls once the target group renders.
      if (g && g !== groupRef.current) {
        pendingAnchorRef.current = key;
        // Open before the group shows, or it is drawn closed and then pushes
        // everything under it down (CLS 0.24–0.30 on a phone).
        setOpenKey(OPEN_KEY_FOR(key));
        router.replace({ pathname, query: { group: g } }, { scroll: false });
        return;
      }
      setOpenKey(OPEN_KEY_FOR(key));
      // Wait a frame so the panel un-hides before measuring scroll position.
      // Scroll to the canonical section id (alias hashes carry no element).
      requestAnimationFrame(() => {
        document
          .getElementById(KEY_TO_ANCHOR[key])
          ?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
      });
    };
    if (followedHashRef.current !== window.location.hash) applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, [profile, router, pathname, groupRef]);

  // MEH-1408: drain a pending anchor once its group has become active — the
  // second half of a cross-group deep link / banner jump. Only fires when the
  // target group is live, so returning to the hub (no pending) is a no-op.
  useEffect(() => {
    const key = pendingAnchorRef.current;
    if (!key || KEY_TO_GROUP[key] !== group) return;
    pendingAnchorRef.current = null;
    setOpenKey(OPEN_KEY_FOR(key));
    requestAnimationFrame(() => {
      document
        .getElementById(KEY_TO_ANCHOR[key])
        ?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    });
  }, [group]);

  if (authLoading || !user || user.role !== "producer") return null;

  if (!profile) {
    return (
      <ProfileNotReady
        failed={loadFailed}
        onRetry={() => {
          setLoadFailed(false);
          setLoadAttempt((attempt) => attempt + 1);
        }}
      />
    );
  }

  // MEH-2460: the groups this owner may see. A group outside the set stays
  // hidden even when reached by ?group= directly.
  const isOrganizer = profile.kind === "organizer";
  // Something she wrote herself: a WhatsApp question or an answered one (MEH-3506).
  const hasOwnQuestions = (profile.custom_questions || []).length + (profile.faqs || []).length > 0;
  const visibleGroupKeys = isOrganizer ? ORGANIZER_GROUP_KEYS : GROUP_KEYS;
  // Review #3711 F2: a group outside the visible set resolves to the HUB, not
  // to "every group hidden" — `?group=products` or an `#products` deep link
  // (holiday hint, reason links) must never leave an organizer on a blank page.
  const effectiveGroup = group && visibleGroupKeys.includes(group) ? group : null;
  const groupHidden = (key) => effectiveGroup !== key;
  // Review #3711 F3: an organizer's profile tile has no categories card, so it
  // must not count one — a member with no card makes a group incompletable.
  const membersOf = (g) =>
    isOrganizer && g === "profile"
      ? GROUP_MEMBERS.profile.filter((k) => k !== "categories")
      : GROUP_MEMBERS[g];

  // MEH-1132: next-step gold marker. The FIRST card in the new funnel order
  // whose summary signal reads empty gets a single 8px accent dot — so the
  // owner always knows where to start. Derived from the SAME profile fields
  // the summaries above compute (no producer-completeness import, no fetch).
  // Falls through to null when nothing is missing → no marker at all.
  const productsForMarker = productsCount ?? profile.products?.length ?? 0;
  // MEH-2937: the live list from LocationsEditor, else the mount-time profile.
  const currentLocations = liveLocations ?? profile.locations ?? [];
  const locationCount = currentLocations.length;
  // The page's own gate: a link to a part the page does not draw leads nowhere.
  const onPage = new Set(infoRowsOf({ ...profile, locations: currentLocations }, today).map((row) => row.id));
  const nextStepKey =
    (profile.images?.length ?? 0) === 0
      ? "images"
      : !isOrganizer && (profile.categories?.length ?? 0) === 0
        ? "categories"
        : !(profile.description || "").trim() || isDefaultDescription(profile.description)
          ? "bio"
          : !isOrganizer && productsForMarker < 3 && (productsForMarker > 0 || !hasWorkshops(profile))
            ? "products"
            : !(profile.phone || "").trim()
              ? "contact"
              : null;
  // ADR-019 / ADR-024: incomplete-affordance is gold (bg-accent),
  // never red — a partial profile is progress. role=img + aria-label so the
  // marker is announced; RTL logical margin-start (ms-*) keeps it beside the
  // title on both directions.
  const nextStepDot = (
    <span
      role="img"
      aria-label={tAcc("next_step_aria")}
      className="inline-block w-2 h-2 rounded-full bg-current text-accent align-middle ms-1.5 shrink-0"
    />
  );

  // MEH-1158: per-card header content previews (Airbnb Listings-tab peek),
  // built from the SAME already-fetched profile the summaries read — no new
  // API calls. Counts stay on the existing summary line (ICU plurals); the
  // preview adds the content itself. Empty card → nothing: the summary says it
  // is empty, and a dashed pill under it read as an empty button (MEH-4467).
  // Products' first name comes from the initial payload join — the
  // live in-card CRUD only feeds the count (payload-only constraint).
  const categoryNames = (profile.categories || []).map((c) => categoryLabel(tRoot, c));
  // MEH-1258: masked license value for the header preview/summary — bullets +
  // last 4 digits (7-10-digit Ministry-of-Health numbers stay identifiable
  // without exposing the whole value in the always-visible header).
  // MEH-2430: the header used to show "•••" + the last 4 digits — which told
  // the owner nothing (staging 27/10: "•••0001"). It now says the licence is
  // on file; the number itself stays inside the open card only, so MEH-1258's
  // "never the full number in the collapsed header" still holds.
  const licenseRaw = (profile.producer_license_number || "").trim();
  const licenseSummary = licenseRaw ? <MarkedText mark="done">{t("license.summary_present")}</MarkedText> : null;
  // MEH-1173: the MEH-532 seed description is not a real description — no
  // preview for it, matching the summary + next-step marker.
  const realDescription =
    (profile.description || "").trim() && !isDefaultDescription(profile.description)
      ? profile.description.trim()
      : "";
  const bioFirstLine = realDescription.split("\n")[0];
  const firstProductName = profile.products?.[0]?.name || "";
  const primaryMethod = profile.primary_contact_method || "whatsapp";
  const contactBacking = METHOD_FIELD[primaryMethod];
  const contactFilled = contactBacking
    ? Boolean((profile[contactBacking] || "").trim())
    : true;
  const ChannelIcon = CHANNEL_ICONS[primaryMethod] || CHANNEL_ICONS.whatsapp;
  const previews = {
    images:
      (profile.images?.length ?? 0) > 0 ? (
        <PreviewThumbs urls={profile.images} />
      ) : null,
    categories:
      categoryNames.length > 0 ? (
        <PreviewChips items={categoryNames} />
      ) : null,
    bio: bioFirstLine ? (
      <span className="block text-xs font-normal text-fg-muted truncate">
        {bioFirstLine}
      </span>
    ) : null,
    products:
      productsForMarker > 0 ? (
        firstProductName ? (
          <PreviewChips items={[firstProductName]} />
        ) : null
      ) : null,
    contact: contactFilled ? (
      <span className="flex items-center gap-1 text-xs font-normal text-fg-muted min-w-0">
        <ChannelIcon size={16} aria-hidden="true" className="shrink-0" />
        <span className="truncate">{tAcc(`channel_${primaryMethod}`)}</span>
      </span>
    ) : null,
    // No `pricing` peek: the card's summary line already is the product and the
    // price, and chips under it said them again (MEH-4467).
    // MEH-1258: never the full number in the collapsed header (it scrolls
    // past shoulders/screenshots); the open card shows it. MEH-2430: the chip
    // says «רישיון» with a check instead of a masked fragment.
    license: licenseSummary ? (
      <span className="inline-block px-2 py-0.5 rounded-full border border-border text-compact font-normal text-fg-muted">
        {licenseSummary}
      </span>
    ) : null,
  };

  // MEH-1408: per-card "has content" signal — the SAME profile fields the
  // summaries / next-step already read (no new fetch, not producer-completeness;
  // deliberately card-local booleans). Feeds the hub per-group completion count.
  const cardFilled = {
    images: (profile.images?.length ?? 0) > 0,
    categories: categoryNames.length > 0,
    bio: realDescription !== "",
    products: productsForMarker > 0,
    pricing: Boolean(profile.top_product_name || profile.price_range),
    ownerStory: Boolean(
      (profile.owner_bio || "").trim() || profile.owner_photo_url
    ),
    license: Boolean(licenseRaw),
    kashrut: hasLiveKashrutBadge(profile),
    delivery:
      profile.has_physical_location !== false ||
      Boolean(profile.offers_delivery) ||
      (profile.partner_stores || []).length > 0 || // MEH-3977
      Boolean(profile.sells_at_markets), // MEH-4423: «דוכן בשוק» answers it too
    // MEH-1544: opt-in field — "filled" means at least one day accepts orders.
    orderWindow: Object.keys(profile.order_window || {}).length > 0,
    // MEH-2264: "filled" = at least one override still ahead. Clock-derived,
    // but this page is client-only (the profile is fetched in the browser),
    // so there is no server pass to disagree with.
    // eslint-disable-next-line no-restricted-syntax -- MEH-3861: client-only, see the comment above
    specialHours: upcomingSpecialCount(profile.special_hours) > 0,
    contact: contactFilled,
    questions: hasOwnQuestions,
    // MEH-2930: the locations card counts as done once the business has store
    // hours — the same test the checklist runs (lib/producer-completeness.js) —
    // read off the editor's live list, so saving hours there moves the tile.
    locations: Boolean(resolveStoreHours({ ...profile, locations: currentLocations })),
  };

  // MEH-2155: the accordion header needs the same resolution the card body
  // shows, so the collapsed summary and the open list can never disagree. Only
  // the two counts are lifted — the header renders no labels, so it needs none.
  const liveQuestionsCount = resolveProducerQuestions(profile, {
    // MEH-2602: the visitor's area, never the business's own city.
    deliveryQuestion: tChips("delivery_to_my_area"),
    orderingQuestion: tChips("ordering_q"),
    paymentQuestion: tChips("payment_q"),
    cancelQuestion: tChips("cancel_q"),
  }).items.length;

  // MEH-1408: hub-tile props per group — completion "{done}/{total}", the
  // next-step dot when the next step lands in this group, and up to two of the
  // group's existing filled previews (MEH-1158 peek).
  const groupTile = (g) => {
    const members = membersOf(g);
    const done = members.filter((k) => cardFilled[k]).length;
    // MEH-1920: hub tiles take only fixed-shape previews (see HUB_PREVIEW_KEYS).
    const hubSafe = members.filter((k) => cardFilled[k] && previews[k] && HUB_PREVIEW_KEYS.has(k));
    const groupPreviews =
      // Dashboard redesign (MEH-4467): the hub is one list now, so a row
      // with nothing structured to show has no preview line. The dashed
      // placeholder kept tiles in a grid the same height, and on a filled
      // group («2 מתוך 2») it read as a field still missing.
      hubSafe.slice(0, 2).map((k) => previews[k]);
    return {
      statusLine: tAcc("hub_progress", { done, total: members.length }),
      marker:
        nextStepKey && KEY_TO_GROUP[nextStepKey] === g ? nextStepDot : undefined,
      previews: groupPreviews,
    };
  };

  // MEH-1237: display name per dirty-card key — REUSES the exact heading
  // strings the accordion headers already render (no duplicated Hebrew). Keys
  // match the reportDirty keys the cards lift up.
  const DIRTY_CARD_NAMES = {
    images: t("images.heading"),
    categories: t("categories.heading"),
    license: t("license.heading"),
    // MEH-4159: a half-filled certificate request is named in the banner too.
    kashrut: t("kashrut.heading"),
    supervisors: t("supervisors.heading"),
    certificates: t("certificates.heading"),
    bio: t("description_card.heading"),
    products: tProducts("section_heading"),
    contact: t("contact_channels.heading"),
    pricing: t("pricing.heading"),
    delivery: t("delivery.heading"),
    hours: t("completeness.fields.hours"),
    orderWindow: t("order_window.heading"),
    specialHours: t("special_hours.heading"),
    extraHours: tExtraHours("heading"),
    questions: t("custom_questions.wa_heading"),
    faq: t("faq.heading"), // MEH-3506
    paymentInfo: t("payment_info.heading"),
    // MEH-2475 (review #3728): the organizer's city card reports dirty state;
    // without a name the banner would flag unsaved work without saying where.
    organizerCity: t("organizer_city.heading"),
    // MEH-2729: dietary scope + grass-fed are one «תגים» card now.
    tags: t("tags.heading"),
    ownerStory: t("owner_story.heading"),
    locations: tLoc("section_heading"),
  };
  // Stable order (matches the accordion render order below), filtered to dirty.
  const DIRTY_ORDER = [
    "images", "categories", "license", "kashrut", "supervisors", "certificates", "bio", "ownerStory", "products", "contact", "pricing", "tags", "locations", "delivery", "hours", "extraHours", "orderWindow", "specialHours", "faq", "questions", "paymentInfo", "organizerCity",
  ];
  const dirtyKeys = DIRTY_ORDER.filter((k) => dirtyMap[k]);

  // MEH-1408: "back to all sections" — a <button> (router.push, NOT an <a>), so
  // the MEH-1100 nav guard doesn't intercept it: hub↔group keeps every card
  // mounted, so returning to the hub never risks unsaved work. Reused across
  // every group wrapper.
  const backLink = (
    <Pressable
      type="button"
      onClick={backToHub}
      data-testid="hub-back"
      className="inline-flex items-center gap-1.5 min-h-touch text-sm font-medium text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
    >
      <ArrowRight size={16} aria-hidden="true" className="ltr:rotate-180" />
      {tAcc("hub_back")}
    </Pressable>
  );
  // Which section is open, under the way back: the title was on the hub only, so
  // an open section had no heading at all (MEH-4467).
  const groupHead = (/** @type {string} */ key) => (
    <div className="space-y-2">
      {backLink}
      <PageTitle kind="tool">{tAcc(`hub_group_${key}`)}</PageTitle>
    </div>
  );

  return (
    // MEH-2460: the chips read the organizer's gate when she is one.
    <EditAccordionKindContext.Provider key={fillKey} value={profile.kind ?? "producer"}>
    <div className="max-w-5xl mx-auto px-4 py-12 space-y-6">
      {/* MEH-1100 + MEH-1237: sticky unsaved-changes banner — sits just under
          the layout's sticky tab nav (top-0 z-10, ~46px tall). Names the dirty
          cards with jump links (Shopify Polaris contextual save bar) instead of
          a generic message, so the owner knows exactly what's unsaved + where. */}
      {anyDirty && (
        <div
          // MEH-2728: under the header AND the tab bar (DashboardLayoutClient.jsx
          // now sticks the tabs at --chrome-top; ~53px stacked below sm, ~45px
          // inline from sm). top-12 sat under the header, out of sight.
          data-top-bar="always"
          className="sticky top-[calc(var(--chrome-top,82px)+3.5rem)] sm:top-[calc(var(--chrome-top,82px)+3rem)] z-10 bg-surface border border-primary rounded-md px-4 py-2 text-sm text-text flex flex-wrap items-center gap-x-2 gap-y-1 shadow-sm"
          role="status"
          data-testid="unsaved-banner"
        >
          <Warning size={16} className="text-primary shrink-0" aria-hidden="true" />
          <span>{t("unsaved_guard.banner_prefix")}</span>
          <span className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
            {dirtyKeys.map((key, i) => (
              <span key={key} className="inline-flex items-center gap-1">
                {i > 0 && (
                  <span aria-hidden="true" className="text-fg-muted">·</span>
                )}
                <Pressable
                  type="button"
                  tapArea
                  onClick={() => jumpToCard(key)}
                  data-testid={`unsaved-jump-${key}`}
                  className="underline underline-offset-2 font-medium hover:text-primary transition-colors"
                >
                  {DIRTY_CARD_NAMES[key]}
                </Pressable>
              </span>
            ))}
          </span>
        </div>
      )}

      {/* MEH-1408 hub-and-spoke: every view below stays MOUNTED and toggles via
          `hidden` (the same MEH-1116 idiom, lifted from per-card to per-group) —
          so card-local unsaved state + the MEH-1100 dirty aggregate survive
          hub↔group navigation. The accordion cards themselves are unchanged:
          anchor ids, summaries, previews, and the MEH-1132 next-step marker all
          carry over; only their grouping + render order moved. */}

      {/* ===== HUB (default — no ?group) ===== */}
      <div hidden={effectiveGroup !== null} className="space-y-6" data-testid="edit-hub">
        <PageTitle kind="tool">{tAcc("hub_title")}</PageTitle>
        {/* Locations as the page shows them (an edit this session wins over the loaded profile). */}
        {showFill && (<PageFillPanel profile={{ ...profile, locations: currentLocations }} readUrl="/producers/me/page-fill/read" saveUrl="/producers/me" blocked={anyDirty}
          onDelivery={takeCatalogDelivery} onOpenDelivery={openDelivery}
          // MEH-4590: a menu changes products only, so only their list remounts
          // and the panel keeps the line that says what was published.
          onSaved={(what) => api.get("/producers/me").then((r) => { setProfile(r.data); rereadLocations(); if (!anyDirty) (what === "menu" ? setProductsKey : setFillKey)((k) => k + 1); })} />)}
        {/* Dashboard redesign (MEH-4467): one card of rows (title, status,
            peek, chevron) instead of six bordered tiles: iOS Settings and
            Shopify's settings list. */}
        <div className="bg-surface border border-border rounded-lg divide-y divide-border overflow-hidden">
          {visibleGroupKeys.map((g) => {
            const tile = groupTile(g);
            return (
              <EditHubCard
                key={g}
                testId={`hub-card-${g}`}
                title={tAcc(`hub_group_${g}`)}
                marker={tile.marker}
                statusLine={tile.statusLine}
                previews={tile.previews}
                // MEH-3762: one tap to a form — the group's first missing
                // card (or its only card) opens as the group opens.
                // Routed through the pending-anchor relay too, so the group-change
                // effect scrolls the opened card into view (the hub's scroll
                // offset would otherwise leave a 3rd/4th card below the fold).
                onClick={() => {
                  const key = autoOpenKeyFor(g, membersOf(g), cardFilled);
                  setOpenKey(key);
                  if (key && KEY_TO_GROUP[key] === g) pendingAnchorRef.current = key;
                  enterGroup(g);
                }}
              />
            );
          }).flatMap((tile, i) =>
            // MEH-3723: «הפרופיל בגוגל» right after «קשר»; never an organizer.
            visibleGroupKeys[i] === "contact" && !isOrganizer ? [tile, <GoogleProfileHubTile key="google-profile" />] : [tile]
          )}
        </div>
      </div>

      {/* ===== GROUP: profile («העסק») — images, categories, bio, owner-story,
              business name. Products + pricing moved to their own group
              (MEH-2433). ===== */}
      <div
        hidden={groupHidden("profile")}
        className="space-y-6"
        data-testid="group-profile"
      >
        {groupHead("profile")}

        {/* ① Edit-tab chunk B — producer-facing gallery images editor */}
        <EditAccordionCard
          anchorId="images"
          title={t("images.heading")}
          summary={tAcc("images_summary", { count: profile.images?.length ?? 0 })}
          preview={previews.images}
          marker={nextStepKey === "images" ? nextStepDot : undefined}
          open={openKey === "images"}
          onToggle={() => toggleKey("images")}
        >
          {/* MEH-3611: the logo sits with the photos — same «who we are» picture set. */}
          <LogoCard profile={profile} onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))} />
          <ImagesCard
            profile={profile}
            onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            reportDirty={reportDirty}
          />
          {/* MEH-339: one video link, under the photos (the page shows it on the cover). */}
          <VideoCard />
        </EditAccordionCard>

        {/* ② Edit-tab chunk A — producer-facing categories editor.
            MEH-2460: never for an organizer — no food category (ADR-036). */}
        {!isOrganizer && (
        <EditAccordionCard
          anchorId="categories"
          title={t("categories.heading")}
          summary={tAcc("categories_summary", {
            count: profile.categories?.length ?? 0,
          })}
          preview={previews.categories}
          marker={nextStepKey === "categories" ? nextStepDot : undefined}
          open={openKey === "categories"}
          onToggle={() => toggleKey("categories")}
        >
          <CategoriesCard
            profile={profile}
            onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            reportDirty={reportDirty}
          />
        </EditAccordionCard>
        )}

        {/* ④ MEH-1173: business description card (hero description + tagline + AI assist) */}
        <EditAccordionCard
          anchorId="bio"
          title={t("description_card.heading")}
          summary={
            (profile.description || "").trim() && !isDefaultDescription(profile.description)
              ? tAcc("bio_present")
              : tAcc("bio_missing")
          }
          preview={previews.bio}
          marker={nextStepKey === "bio" ? nextStepDot : undefined}
          open={openKey === "bio"}
          onToggle={() => toggleKey("bio")}
        >
          <DescriptionCard
            profile={profile}
            onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            reportDirty={reportDirty}
            textOffers={textOffers}
            onOpenCard={jumpToCard}
            blocked={anyDirty}
          />
        </EditAccordionCard>

        {/* ④b MEH-1335 chunk 3 — owner-story editor (bio + photo). The public
            owner card (OwnerCard, MEH-1334 — heading key owner_story.heading)
            wakes its bio/photo variants up on its own once these fields hold
            data. */}
        <EditAccordionCard
          anchorId="owner-story"
          title={t("owner_story.heading")}
          summary={[
            (profile.owner_bio || "").trim() || profile.owner_photo_url
              ? tAcc("owner_present")
              : tAcc("owner_missing"),
            // MEH-2699: the closed card says when the reservist claim is on —
            // the badge's own label, no new copy.
            profile.reservist_owned ? reservistBadge.label : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          open={openKey === "ownerStory"}
          onToggle={() => toggleKey("ownerStory")}
        >
          <div className="space-y-4">
            <OwnerStoryCard
              profile={profile}
              onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
              reportDirty={reportDirty}
            />
            {/* MEH-2699 «עסק של מילואימניקים» — a claim about the OWNERS, so it
                lives inside «מאחורי העסק» as one switch that saves on toggle
                (Google/Yelp: one row in an identity group, never its own card).
                The #reservist-owned deep link still lands here — see
                lib/dashboard-edit-anchors.js. */}
            <div id="reservist-owned" className="scroll-mt-24">
              <ReservistOwnedCard
                profile={profile}
                onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
              />
            </div>
          </div>
        </EditAccordionCard>

        {/* MEH-2063: business-name editor moved LAST in the group — renaming
            is a rare, request-based action (files a REQUEST rather than
            writing its value; the public name does not move until an admin
            approves — MEH-1851 removed `name` from _PRODUCER_WRITABLE_FIELDS,
            this is the sanctioned route back, MEH-1872) and sits below the
            content cards edited every week, not above them (industry
            convention: frequent content actions first, rare administrative
            actions last — GitHub "Danger Zone" / Shopify store details).
            anchorId unchanged (deep-link contract MEH-1106). */}
        <EditAccordionCard
          anchorId="business-name"
          title={tName("heading")}
          summary={tName("accordion_summary")}
          open={openKey === "businessName"}
          onToggle={() => toggleKey("businessName")}
        >
          <BusinessNameCard profile={profile} onRenamed={(name) => setProfile((p) => (p ? { ...p, name } : p))} />
        </EditAccordionCard>
      </div>

      {/* ===== GROUP: products (MEH-2433) — products, pricing, tags (the offer left for «כלים», MEH-3785)
              (MEH-2729: dietary scope + grass-fed in one card). Split out of the profile group: the products
              card is the most edited and a submit requirement, and it sat
              fourth inside «הפרופיל שלך». ===== */}
      <div
        hidden={groupHidden("products")}
        className="space-y-6"
        data-testid="group-products"
      >
        {groupHead("products")}

        {/* ⑤ MEH-999 follow-up — producer-facing product-catalog editor. Self-
            fetching (no profile prop): full CRUD against /producers/me/products.
            Relocated from settings/page.jsx, where it was defined but never
            mounted. MEH-1116: summary count seeds from the page profile's joined
            products and goes live via onCountChange once the card has fetched. */}
        <EditAccordionCard
          anchorId="products"
          title={tProducts("section_heading")}
          summary={tAcc("products_summary", {
            count: productsCount ?? profile.products?.length ?? 0,
          })}
          preview={previews.products}
          marker={nextStepKey === "products" ? nextStepDot : undefined}
          metElsewhere={hasWorkshops(profile)}
          open={openKey === "products"}
          onToggle={() => toggleKey("products")}
        >
          {/* MEH-1306: back-link to the public products section — lives in the
              expanded body (the header is a <button>; no nested interactives). */}
          <ViewOnPageLink producerId={profile.id} status={profile.status} kind={profile.kind} slug={profile.slug} anchor="section-products" />
          {/* MEH-2094: the top-product choice lives in the product row now.
              Same onSave patch shape every other card here uses, so the
              pricing completeness check (:627) and the accordion summary
              (:866) see the new value on the same tick. */}
          <ProductsSection
            key={productsKey}
            embedded
            expectedCount={profile.products?.length ?? 0}
            onCountChange={setProductsCount}
            topProductName={profile.top_product_name}
            topProductId={profile.top_product_id}
            onTopProductChange={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            takesOrders={Boolean(profile.takes_site_orders)}
            onDelivery={takeCatalogDelivery}
            onOpenDelivery={openDelivery}
            accountEmail={user.email}
            hasWorkshops={hasWorkshops(profile)}
            sharePage={discountSharePage(profile)}
            photosAsked={photosAsked}
            live={profile.status === "approved"}
          />
        </EditAccordionCard>

        {/* MEH-1242 PR3 — price range + top product editor. MEH-1408 put it in
            the profile group (descriptive marketing info; the DNA carries no
            transactions, so it is not a checkout flow). MEH-2433: it moved
            with the products into their own group — still descriptive, now
            beside the catalog it describes. */}
        <EditAccordionCard
          anchorId="pricing"
          title={t("pricing.heading")}
          summary={
            [profile.top_product_name, profile.price_range]
              .filter(Boolean)
              .join(" · ") || tAcc("pricing_summary_empty")
          }
          open={openKey === "pricing"}
          onToggle={() => toggleKey("pricing")}
        >
          {/* MEH-4467: the page has no such part while it is empty, so there is nothing to look at. */}
          {(profile.top_product_name || profile.price_range || productsForMarker > 0) ? <ViewOnPageLink producerId={profile.id} status={profile.status} kind={profile.kind} slug={profile.slug} anchor="section-products" testId="view-on-page-pricing" /> : null}
          <PricingCard
            profile={profile}
            onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            reportDirty={reportDirty}
          />
        </EditAccordionCard>

        {/* MEH-3785: «הטבה» moved to its own page, /producer/dashboard/offer,
            reached from «כלים» › «להציע ללקוחות» (Shopify keeps discounts apart
            from products). */}


        {/* MEH-2729 — ONE «תגים» card for what the business declares about
            itself: «תזונה» (MEH-1508 — whole-catalog vegan / vegetarian +
            gluten facility) and «גידול במרעה» (MEH-1851 row 23) as
            sub-sections, one save. Sapir (6/11): one card per tag made the
            products group grow with every new tag. A future declared tag is a
            sub-section inside TagsCard, not a new card here (Google Business
            Profile attribute groups / Airbnb amenity categories). Kashrut stays
            in the trust group (a certificate we check); the reservist switch
            stays in the owner story. */}
        <EditAccordionCard
          anchorId="tags"
          title={t("tags.heading")}
          summary={t("tags.summary", { count: activeTagCount(profile) })}
          open={openKey === "tags"}
          onToggle={() => toggleKey("tags")}
        >
          <TagsCard
            profile={profile}
            onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            reportDirty={reportDirty}
          />
        </EditAccordionCard>

        {/* MEH-2695 — a business that needs a tag we don't offer writes to us
            through the existing contact page (same target as
            DashboardFooter.jsx:50). No request form before launch, on purpose:
            tags stay an editorial call. Copy approved word-for-word 05/11. */}
        <p
          data-testid="badge-request-line"
          className="text-sm text-fg-muted px-1"
        >
          {t("badge_request.prompt")}{" "}
          <Link
            href="/contact?topic=business"
            className="inline-flex items-center min-h-touch font-medium text-primary underline underline-offset-2"
          >
            {t("badge_request.link")}
          </Link>
        </p>
      </div>

      {/* ===== GROUP: location — locations, delivery, order window, special
              hours (the offer moved to products, MEH-2433) ===== */}
      <div
        hidden={groupHidden("location")}
        className="space-y-6"
        data-testid="group-location"
      >
        {groupHead("location")}

        {/* MEH-2058: the duplicate "מיקום על המפה" card (owner-facing
            Producer.lat/lng/city editor) was removed here — LocationsEditor
            below is now the section's only location-writing surface. */}

        {/* MEH-1421 (MEH-1388 chunk 4a): multi-location editor (branch / pickup /
            market_stand). NOT gated on has_physical_location — a delivery-only
            producer may still run pickup points (chunk 2 reversed MEH-213 so
            those appear on the map). Owner CRUD against /producers/me/locations;
            the single-primary + same-city-label invariants live server-side. */}
        <EditAccordionCard
          anchorId="locations"
          title={tLoc("section_heading")}
          summary={
            // MEH-2430: was a bare number ("10"); now "N מיקומים".
            // MEH-2937: the editor's live list wins over the mount-time profile.
            locationCount
              ? tLoc("count_summary", { count: locationCount })
              : tLoc("empty_title")
          }
          open={openKey === "locations"}
          onToggle={() => toggleKey("locations")}
        >
          {onPage.has("section-location") ? <ViewOnPageLink producerId={profile.id} status={profile.status} kind={profile.kind} slug={profile.slug} anchor="section-location" testId="view-on-page-locations" /> : null}
          <LocationsEditor onLocationsChange={setLiveLocations} onReadFailed={setLocationsFailed} hoursElsewhere refreshKey={locationsRefresh} daysFromOrders={Boolean(profile?.takes_site_orders)} />
        </EditAccordionCard>

        {/* MEH-1242 PR5 — location-mode + delivery editor (owner now writes
            has_physical_location / offers_delivery / delivery_nationwide + cities). */}
        <EditAccordionCard
          anchorId="delivery"
          title={t("delivery.heading")}
          summary={
            [
              // MEH-2447: her own «בתיאום מראש» answer, not «חנות פיזית».
              profile.has_physical_location !== false
                ? tAcc(profile.by_arrangement ? "delivery_mode_arranged" : "delivery_mode_store")
                : null,
              profile.offers_delivery ? tAcc("delivery_mode_delivery") : null,
              // MEH-3977: «נמכר דרך חנויות אחרות».
              (profile.partner_stores || []).length > 0 ? tAcc("delivery_mode_partner_stores") : null,
              // MEH-4423: «דוכן בשוק» — the box's own label, not a second copy.
              profile.sells_at_markets ? tStands("field_label") : null,
            ]
              .filter(Boolean)
              .join(" · ") || tAcc("delivery_none")
          }
          open={openKey === "delivery"}
          onToggle={() => toggleKey("delivery")}
        >
          {onPage.has("section-delivery") ? <ViewOnPageLink producerId={profile.id} status={profile.status} kind={profile.kind} slug={profile.slug} anchor="section-delivery" testId="view-on-page-delivery" /> : null}
          <DeliveryCard
            profile={profile}
            catalog={catalogDelivery}
            onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            reportDirty={reportDirty}
          />
          {/* MEH-1676: the owner's switch for the public «לא מגיעים אליך?» CTA. */}
          <CoverageCtaToggle
            producer={profile}
            onSaved={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
          />
        </EditAccordionCard>


        {/* MEH-3790 — one «שעות» card: each location's opening hours (moved
            out of the location form), the weekly order window and dated
            exceptions. Sapir 24/11, reversing MEH-2142's per-form hours and
            MEH-2264's separate holiday card. */}
        <HoursCard
          profile={profile}
          locations={currentLocations}
          open={openKey === "hours"}
          onToggle={() => toggleKey("hours")}
          onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
          reportDirty={reportDirty}
          onHoursSaved={rereadLocations}
          locationsFailed={locationsFailed}
          onGoToLocations={() => {
            setOpenKey("locations");
            document.getElementById("locations")?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
          }}
        />
      </div>

      {/* ===== GROUP: contact — contact-channels, questions ===== */}
      <div
        hidden={groupHidden("contact")}
        className="space-y-6"
        data-testid="group-contact"
      >
        {groupHead("contact")}

        {/* ⑥ MEH-296 Chunk 3b — producer-facing contact-channel editor */}
        <EditAccordionCard
          anchorId="contact-channels"
          title={t("contact_channels.heading")}
          summary={<>
            {profile.phone && <><MarkedText mark="done">{tAcc("contact_phone_ok")}</MarkedText>{" · "}</>}
            {tAcc("contact_primary", {
              channel: tAcc(
                `channel_${profile.primary_contact_method || "whatsapp"}`
              ),
            })}
          </>}
          // MEH-4467: no preview, the summary line already says the channel; the hub tile shows it.
          marker={nextStepKey === "contact" ? nextStepDot : undefined}
          open={openKey === "contact"}
          onToggle={() => toggleKey("contact")}
        >
          <ContactChannelsCard
            profile={profile}
            productsCount={productsCount}
            onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            reportDirty={reportDirty}
            onMethodChange={setLiveContactMethod}
            onPhoneVerified={() => setProfile((p) => (p ? { ...p, phone_verified: true } : p))}
          />
        </EditAccordionCard>

        {/* MEH-2475: an organizer's city — shown on her public page, and she
            has no locations editor (the location group is hidden for her). */}
        {isOrganizer && (
          <EditAccordionCard
            anchorId="organizer-city"
            title={t("organizer_city.heading")}
            summary={profile.city ? <CityName city={profile.city} /> : ""}
            open={openKey === "organizerCity"}
            onToggle={() => toggleKey("organizerCity")}
          >
            <OrganizerCityCard
              profile={profile}
              onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
              reportDirty={reportDirty}
            />
          </EditAccordionCard>
        )}

        {/* ⑦ «שאלות נפוצות»: her own questions and answers (MEH-3506), then the
            WhatsApp questions (MEH-210 Phase 2). */}
        <EditAccordionCard
          anchorId="questions"
          title={tChips("common_questions")}
          // MEH-2155: the summary used to read "עוד אין שאלות מותאמות" while
          // the public page was serving a full set of category defaults —
          // literally true about the custom field, and false about the page the
          // card claims to describe. It counts the items the page is ACTUALLY
          // showing, whatever their kind (MEH-3506).
          summary={tAcc("questions_summary", { count: liveQuestionsCount })}
          open={openKey === "questions"}
          onToggle={() => toggleKey("questions")}
        >
          <CustomQuestionsCard
            profile={profile}
            onSave={(q) => setProfile((p) => p ? { ...p, custom_questions: q } : p)}
            reportDirty={reportDirty}
            primaryMethod={liveContactMethod}
          >
            {/* An organizer (T10) has no business page to answer questions on. */}
            {!isOrganizer && (
              <FaqCard
                profile={profile}
                onChange={(update) => setProfile((p) => (p ? { ...p, faqs: update(p.faqs || []) } : p))}
                onTopicAnswered={(topic) => setProfile((p) => (p ? { ...p, unanswered_topics: (p.unanswered_topics || []).filter((row) => row.topic !== topic) } : p))}
                onStillRight={(id) => setProfile((p) => (p ? { ...p, stale_faq_ids: (p.stale_faq_ids || []).filter((x) => x !== id) } : p))}
                reportDirty={reportDirty}
                active={openKey === "questions"}
              />
            )}
          </CustomQuestionsCard>
        </EditAccordionCard>

        {/* MEH-3035 chunk 2 — how customers pay. Opt-in, like the order window:
            NOT a GROUP_MEMBERS entry, so the hub's "{done}/{total}" for this
            group does not change for every existing business. The public answer
            is the «איך משלמים?» chip beside the questions above (chunk 3), which
            is why the card sits directly under them. Businesses only: an
            organizer's page has no contact card for the answer to sit in. */}
        {!isOrganizer && (
        <EditAccordionCard
          anchorId="payment-info"
          title={t("payment_info.heading")}
          summary={(() => {
            // Same "is it set" rule as the page chip (paymentAnswer): a timing
            // or a note alone still shows the question, so the card says so.
            const pa = paymentAnswer(profile.payment_info);
            if (!pa) return t("payment_info.summary_empty");
            const parts = pa.methods.map((m) => t(`payment_info.methods.${m}`));
            if (pa.timing) parts.push(t(`payment_info.timings.${pa.timing}`));
            return parts.length > 0 ? parts.join(" · ") : pa.note;
          })()}
          open={openKey === "paymentInfo"}
          onToggle={() => toggleKey("paymentInfo")}
        >
          <PaymentInfoEditor
            profile={profile}
            onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            reportDirty={reportDirty}
          />
        </EditAccordionCard>
        )}
      </div>

      {/* ===== GROUP: trust — one unified "אישורים ותעודות" card composing the
              existing license + kashrut bodies as stacked sections (composition
              only — the card internals are untouched; the #license / #kashrut
              deep-link anchors move to the inner sub-sections). MEH-2433: last
              in the hub, and down to licence + kashrut only — the dietary and
              grass-fed claims moved to the products group. ===== */}
      <div
        hidden={groupHidden("trust")}
        className="space-y-6"
        data-testid="group-trust"
      >
        {groupHead("trust")}

        <EditAccordionCard
          anchorId="trust"
          title={tAcc("hub_trust_card")}
          summary={<>
            {licenseSummary || t("license.summary_empty")}{" · "}
            {hasLiveKashrutBadge(profile)
              ? tAcc("kashrut_has")
              : tAcc(kashrutLapsed(profile) ? "kashrut_lapsed" : "kashrut_none")}
          </>}
          // MEH-4467: no preview, the summary line already says «רישיון ✓»; the hub tile shows it.
          recommended={licenseMissingForProfile(profile)}
          open={openKey === "trust"}
          onToggle={() => toggleKey("trust")}
        >
          {/* ②b MEH-1258 — producer license editor (sub-section of the unified
              trust card; heading reuses the prior accordion-header key). */}
          <div id="license" className="scroll-mt-24">
            <Heading level={3} size={5} className="mb-3">
              {t("license.heading")}
            </Heading>
            <LicenseCard
              profile={profile}
              onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
              reportDirty={reportDirty}
            />
          </div>

          {/* ②c MEH-1167 — kashrut-request card (second sub-section). Self-
              fetches its request list. Badges land via admin approval; the
              one profile write is «המטבח שלכם» (MEH-4379), hence onSave. */}
          <div
            id="kashrut"
            className="scroll-mt-24 mt-8 pt-6 border-t border-border"
          >
            <Heading level={3} size={5} className="mb-3">
              {t("kashrut.heading")}
            </Heading>
            <KashrutCard
              profile={profile}
              reportDirty={reportDirty}
              onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            />
          </div>

          {/* MEH-4467 «מי משגיח»: beside kashrut and apart from it, because a
              body with no rabbinate certificate is not a kosher badge. */}
          <div
            id="supervisors"
            className="scroll-mt-24 mt-8 pt-6 border-t border-border"
          >
            <Heading level={3} size={5} className="mb-3">
              {t("supervisors.heading")}
            </Heading>
            <SupervisorCard reportDirty={reportDirty} />
          </div>

          {/* ②d MEH-4159 — organic and olive-oil certificates: the same
              request flow, each with its own expiry. */}
          <div
            id="certificates"
            className="scroll-mt-24 mt-8 pt-6 border-t border-border"
          >
            <Heading level={3} size={5} className="mb-3">
              {t("certificates.heading")}
            </Heading>
            <CertBadgesCard reportDirty={reportDirty} />
          </div>
        </EditAccordionCard>
      </div>
    </div>
    </EditAccordionKindContext.Provider>
  );
}
