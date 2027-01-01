// @ts-check
/**
 * Module:   api-responses
 * Purpose:  The response schemas the app's non-map call sites parse with
 *           (workflow rule 19), taken from the GENERATED schemas in
 *           lib/generated/api.zod.js under the names the call sites use.
 * Does NOT: declare a single response field. Every schema here is a generated
 *           one, a `pick` of one, a generated one with an extra `check`, or one
 *           whose existing key gets a looser check (`safeExtend`, the invite
 *           email and the saved-items envelope — each says why).
 *           That is the point of the file: a hand-written field list is what
 *           stripped fields silently seven times (MEH-826 … MEH-1719), and
 *           `ApiResponsesNoFieldLists.test.js` fails if one comes back here.
 *           The producer feed schemas of the grid and /map stay in
 *           lib/schemas.js, as do the request-side schemas (Sapir's 14/08
 *           ruling on MEH-1748 keeps the request side hand-written).
 * Related:  lib/generated/api.zod.js (orval, from backend/openapi.json —
 *           never edited by hand; scripts/checks/openapi-codegen-drift-guard.sh)
 * History:  MEH-1748 (replaces the hand-written lib/api-schemas.js)
 *
 * WHY `pick` in three places
 *   A call site that reads two fields of a large response would otherwise fail
 *   on any of the other fields — and for a write that already succeeded
 *   (ProducerAdminCreatedSchema and DraftProductSchema, in
 *   api-responses-admin.js) that would show an error for a business or product
 *   that was in fact created. `pick` keeps the generated type of the fields it
 *   names, so the field list is still the backend's, not ours.
 *
 * WHY every derived schema carries a @__PURE__ mark
 *   A call at module level (`X.check(...)`, `zod.pick(...)`) may be kept by a
 *   bundler even when nothing imports its result, keeping every generated
 *   schema it touches alive with it. The generated file marks its own schemas
 *   the same way (orval `variant: 'mini'`). Measured on `next build` 20/11
 *   (gz of each route's client chunks, branch vs staging): /producers +4.2 KB,
 *   /claim +1.9 KB, /about +1.9 KB, home −1.3 KB, /favorites −2.5 KB,
 *   /group-buys/[id] −2.5 KB — inside MEH-1748's +5 KB gate for /producers.
 *
 * WHY three groups of schemas live in files of their own
 *   A page that loads this module also gets, whole, every generated schema a
 *   `pick`, `check` or `safeExtend` here is built from, unused or not. So the
 *   ones only some screens read are apart: api-responses-admin.js (the admin),
 *   api-responses-business.js (a whole business), api-responses-saved.js
 *   (/favorites). Moving them took 3.7 KB off the first load of /producers
 *   and /map (MEH-4467, 29/12/2026). A new schema of theirs goes there, not here.
 *
 * WHY the extra checks
 *   The backend contract says `url: str`; the screens copy that URL into a chat
 *   or a clipboard, so an empty or non-URL string must route to the error
 *   state. Same for a name that becomes a page heading. These are rules about
 *   the screen, not about the response shape, so they sit on top of the
 *   generated schema instead of replacing it.
 */
import * as zod from "zod/mini";
import {
  GetMyVideoProducersMeVideoGetResponse,
  AuthorizeApproveOauthAuthorizeApprovePostResponse,
  ListConnectionsOauthConnectionsGetResponse,
  ListOwnerPasskeysAuthOwnerPasskeyGetResponse,
  AuthorizeCheckOauthAuthorizeCheckPostResponse,
  ClaimProducerProducerClaimPostResponse,
  GetFavoritesUsersMeFavoritesGetResponseItem,
  GetShareUsersMeFavoritesShareGetResponse,
  GetOwnerInviteAuthOwnerInviteTokenGetResponse,
  GetReviewInviteLinkProducersMeReviewLinkGetResponse,
  ListMyTestimonialsProducersMeTestimonialsGetResponse,
  UploadMyTestimonialProducersMeTestimonialsPostResponse,
  GetSavedIdsUsersMeSavedIdsGetResponse,
  GetStatsStatsGetResponse,
  InviteStaffProducersMeStaffPostResponse,
  PreviewStaffInviteStaffInvitesPreviewPostResponse,
  ListCategoriesCategoriesGetResponse,
  ListMyGroupBuysProducersMeGroupBuysGetResponseItem,
  ListPickupsProducersMeGroupBuysGroupBuyIdPickupsGetResponse,
  ListReviewsNestedProducersProducerIdReviewsGetResponse,
  ListStaffProducersMeStaffGetResponse,
  GetMyRestockRequestsProducersProducerIdRestockRequestsMineGetResponse,
  GetMySlotAlertsProducersProducerIdSlotAlertsMineGetResponse,
  PreviewClaimProducerClaimPreviewPostResponse,
  ProducerNameCheckProducerNameCheckGetResponse,
  ProducerIdentityCheckProducerIdentityCheckPostResponse,
  OwnershipCodeProducersProducerIdOwnershipRequestCodePostResponse,
  OwnershipRequestProducersProducerIdOwnershipRequestPostResponse,
  ProducerAccessRequestProducerAccessRequestPostResponse,
  RandomProducerProducersRandomGetResponse,
  UpdateGroupBuyStatusGroupBuysGroupBuyIdStatusPatchResponse,
  GoogleCodeAuthGoogleCodePostResponse,
  MatchCitiesCitiesMatchPostResponse,
  ListPartnerStoresPartnerStoresGetResponse,
  SearchProductsSearchProductsGetResponse,
  ListCardProductsSearchCardProductsGetResponse,
  MyAlertReachProducersMeAlertReachGetResponse,
} from "@/lib/generated/api.zod";

/** @param {unknown} value */
export const isUrl = (value) => zod.safeParse(zod.url(), value).success;

/** @param {unknown} value */
export const isFilled = (value) => typeof value === "string" && value.trim().length > 0;

/**
 * The element schema of an array field on a generated object — the generated
 * file inlines row schemas, so this is how a per-row caller gets one without
 * redeclaring it.
 * @param {any} objectSchema
 * @param {string} key
 * @returns {any}
 */
export const rowOf = (objectSchema, key) => objectSchema.shape[key].def.element;

// --- home page ------------------------------------------------------------
export const CategoriesResponseSchema = ListCategoriesCategoriesGetResponse;
export const StatsSchema = GetStatsStatsGetResponse;
export const RandomProducerSchema = RandomProducerProducersRandomGetResponse;

// --- city fields ----------------------------------------------------------
// MEH-3867: a pasted list of cities, checked in one request.
export const CitiesMatchSchema = MatchCitiesCitiesMatchPostResponse;
// MEH-4272: the «חנויות מוכרות» chips under «שמות החנויות».
export const KnownPartnerStoresSchema = ListPartnerStoresPartnerStoresGetResponse;

// --- favorites and saved items -------------------------------------------
// The hearts' cache needs `producer_id` only. Picking it keeps one bad nested
// producer from emptying every heart on the site.
export const FavoritesResponseSchema = /* @__PURE__ */ zod.array(
  zod.pick(GetFavoritesUsersMeFavoritesGetResponseItem, { producer_id: true }),
);
// The /favorites page row, parsed one row at a time (MEH-1713: one bad row
// costs one card). The nested producer is the whole ProducerListOut, so no
// field ProducerCard renders can be stripped.
export const FavoriteWithProducerSchema = GetFavoritesUsersMeFavoritesGetResponseItem;

// MEH-4783: the link that shows a user's saved businesses; token null = private.
export const FavoritesShareSchema = GetShareUsersMeFavoritesShareGetResponse;
export const SavedIdsResponseSchema = GetSavedIdsUsersMeSavedIdsGetResponse;

// --- reviews --------------------------------------------------------------
export const ReviewInviteLinkSchema = /* @__PURE__ */ GetReviewInviteLinkProducersMeReviewLinkGetResponse.check(
  zod.refine((body) => isUrl(body.url), { message: "review link is not a URL" }),
);
// MEH-4271: the owner's praise screenshots, with their review status.
export const MyTestimonialsSchema = ListMyTestimonialsProducersMeTestimonialsGetResponse;
export const MyTestimonialSchema = UploadMyTestimonialProducersMeTestimonialsPostResponse;
// ReviewOut carries `user_name`; the share card must never print it, and
// ApiResponsesNoFieldLists.test.js holds the card to that.
// The contract says `stars: int`; the card draws that many stars, so a value
// outside 1–5 is a malformed page (the hand-written schema held the same line).
const MAX_STARS = 5;
export const ReviewsPageSchema = /* @__PURE__ */ ListReviewsNestedProducersProducerIdReviewsGetResponse.check(
  zod.refine((page) => page.reviews.every((r) => r.stars >= 1 && r.stars <= MAX_STARS), {
    message: "a review has stars outside 1–5",
  }),
);

// --- claim a draft business ----------------------------------------------
export const ProducerClaimPreviewSchema = /* @__PURE__ */ PreviewClaimProducerClaimPreviewPostResponse.check(
  zod.refine((body) => isFilled(body.name), { message: "preview has no name" }),
);
export const ProducerClaimResultSchema = ClaimProducerProducerClaimPostResponse;

// Owner MCP: the consent page that connects Claude / ChatGPT to a business.
export const OAuthCheckSchema = AuthorizeCheckOauthAuthorizeCheckPostResponse;
export const OAuthDecisionSchema = AuthorizeApproveOauthAuthorizeApprovePostResponse;
// MEH-2109: the «עוזרי AI מחוברים» card on /settings → security.
export const OAuthConnectionsSchema = ListConnectionsOauthConnectionsGetResponse;
// MEH-4467: the «כניסה בלי סיסמה» card, same tab.
export const OwnerPasskeysSchema = ListOwnerPasskeysAuthOwnerPasskeyGetResponse;

// --- owner invite ----------------------------------------------------------
// `email` is `zod.email()` in the generated schema, stricter than the backend's
// own EmailStr (zod rejects e.g. a Hebrew local part that email-validator
// accepts). The page shows it read-only, so a stricter check here would turn a
// valid invite into the "malformed invite" page. The key is the generated one;
// only its check is relaxed to "a string or nothing".
export const INVITE_EMAIL = { email: zod.optional(zod.nullable(zod.string())) };
export const OwnerInvitePublicSchema = /* @__PURE__ */ zod.safeExtend(
  GetOwnerInviteAuthOwnerInviteTokenGetResponse,
  INVITE_EMAIL,
).check(
  zod.refine((body) => isFilled(body.producer_name), { message: "invite has no business name" }),
);

// --- group buys -----------------------------------------------------------
export const GroupBuyStatusResultSchema = UpdateGroupBuyStatusGroupBuysGroupBuyIdStatusPatchResponse;
// GroupBuyOut.status is a plain `str` in the contract, but the card's action
// buttons branch on it, so an unknown value must fail the row rather than
// render a card with no actions. The four values come from the generated
// status-change response, whose `status` IS the closed set — not from a list
// written here.
const GROUP_BUY_STATUS = /* @__PURE__ */ (() => GroupBuyStatusResultSchema.shape.status)();
export const OwnerGroupBuySchema = /* @__PURE__ */ ListMyGroupBuysProducersMeGroupBuysGetResponseItem.check(
  zod.refine((row) => zod.safeParse(GROUP_BUY_STATUS, row.status).success, {
    message: "unknown group-buy status",
    path: ["status"],
  }),
);
// MEH-3735: the owner's pickup list for one group buy (codes, never names).
export const GroupBuyPickupsSchema = ListPickupsProducersMeGroupBuysGroupBuyIdPickupsGetResponse;

// --- sign-up --------------------------------------------------------------
export const NameCheckResponseSchema = ProducerNameCheckProducerNameCheckGetResponse;
// MEH-3884: «this business already has a page», under the phone field.
export const IdentityCheckResponseSchema = ProducerIdentityCheckProducerIdentityCheckPostResponse;
// MEH-4096: «בקשת גישה» answers only whether the request went out.
export const AccessRequestResponseSchema = ProducerAccessRequestProducerAccessRequestPostResponse;
// MEH-4590: «לניהול החנות» on the page itself: the same, and what comes next.
export const OwnershipRequestResponseSchema = OwnershipRequestProducersProducerIdOwnershipRequestPostResponse;
export const OwnershipCodeResponseSchema = OwnershipCodeProducersProducerIdOwnershipRequestCodePostResponse;

// --- sign-in --------------------------------------------------------------
// MEH-3690: our own Google button reads the ID token the code was swapped for.
export const GoogleCodeResponseSchema = GoogleCodeAuthGoogleCodePostResponse;

// MEH-3526: the owner's order-staff list, and the row an invite answers with.
export const StaffListOutSchema = ListStaffProducersMeStaffGetResponse;
export const StaffMemberOutSchema = InviteStaffProducersMeStaffPostResponse;
// MEH-4137: whose team and which (masked) address, for the invite page.
export const StaffInvitePreviewSchema = PreviewStaffInviteStaffInvitesPreviewPostResponse;

// MEH-4000 follow-up: the products of one business the buyer waits for.
export const MyRestockRequestsSchema = GetMyRestockRequestsProducersProducerIdRestockRequestsMineGetResponse;
// MEH-3216 follow-up: the full order times of one business the buyer waits for.
export const MySlotAlertsSchema = GetMySlotAlertsProducersProducerIdSlotAlertsMineGetResponse;

// --- search ----------------------------------------------------------------
/** Product cards on the search results page (components/SearchProductRow.jsx). */
export const SearchProductsSchema = SearchProductsSearchProductsGetResponse;
/** The products on the photos of the large card, by business (components/CardPhotoSwipe.jsx). */
export const CardProductsSchema = ListCardProductsSearchCardProductsGetResponse;

/** MEH-339: the owner's video card (every /producers/me/video answer has this shape). */
export const OwnerVideoSchema = GetMyVideoProducersMeVideoGetResponse;

/** MEH-4281: how many customers a new product reaches (`AlertReachLine.jsx`). */
export const AlertReachSchema = MyAlertReachProducersMeAlertReachGetResponse;
