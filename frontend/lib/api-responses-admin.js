// @ts-check
/**
 * Module:   api-responses-admin
 * Purpose:  The response schemas only the admin's screens parse with.
 *           Same rules as lib/api-responses.js, which says why: every schema
 *           here is a generated one, never a hand-written field list.
 * WHY apart: a schema built from a generated one stays in every page that loads
 *           its module, with the whole schema behind it. In one file /producers
 *           downloaded the admin's answers too (MEH-4467, 29/12/2026).
 * Related:  lib/api-responses.js; ApiResponsesNoFieldLists.test.js holds all of them.
 */
import * as zod from "zod/mini";
import { INVITE_EMAIL, isFilled, isUrl } from "@/lib/api-responses";
import {
  AdminCreateDraftProductAdminProducersProducerIdProductsPostResponse,
  ListPendingVideosAdminVideosPendingGetResponse,
  AdminCreateProducerAdminProducersPostResponse,
  CreateClaimLinkAdminProducersProducerIdClaimLinkPostResponse,
  MergeDraftIntoOwnerAdminProducersDraftIdMergeOwnerPostResponse,
  MergeOwnedIntoThisAdminProducersKeepIdMergeOwnedPostResponse,
  AdminIdentityMatchesAdminProducersProducerIdIdentityMatchesGetResponse,
  CreateOwnerInviteAdminProducersProducerIdOwnerInvitePostResponse,
  AdminTestimonialQueueAdminTestimonialsGetResponse,
  ListRequestsAdminRequestsGetResponse,
  ListPendingProductStampsAdminProductStampsGetResponse,
  GrantKashrutBadgeAdminProducersProducerIdKashrutPostResponse,
  SmartSearchSearchGetResponse,
  AdminSetProductSourceAdminProducersProducerIdProductsProductIdSourcePutResponse,
  AdminProductSourceSuggestionsAdminProducersProducerIdProductSourceSuggestionsGetResponse,
  ReadKashrutCertAdminKashrutReadCertPostResponse,
} from "@/lib/generated/api.zod";

export const ProducerAdminCreatedSchema = /* @__PURE__ */ zod.pick(AdminCreateProducerAdminProducersPostResponse, {
  id: true,
});

// MEH-3865: the admin's «העברת הטיוטה לבעלים» answer.
export const DraftMergeSchema = MergeDraftIntoOwnerAdminProducersDraftIdMergeOwnerPostResponse;

// MEH-3885: the edit page's «pages that look like this one» panel.
export const OwnedMergeSchema = MergeOwnedIntoThisAdminProducersKeepIdMergeOwnedPostResponse;

export const IdentityMatchesSchema = AdminIdentityMatchesAdminProducersProducerIdIdentityMatchesGetResponse;

// MEH-3081: the admin attaches a kashrut certificate (AdminKashrutPanel).
export const KashrutGrantSchema = GrantKashrutBadgeAdminProducersProducerIdKashrutPostResponse;

export const ProducerClaimLinkSchema = /* @__PURE__ */ CreateClaimLinkAdminProducersProducerIdClaimLinkPostResponse.check(
  zod.refine((body) => isUrl(body.url), { message: "claim link is not a URL" }),
);

export const OwnerInviteCreatedSchema = /* @__PURE__ */ zod.safeExtend(
  CreateOwnerInviteAdminProducersProducerIdOwnerInvitePostResponse,
  INVITE_EMAIL,
).check(
  zod.refine((body) => isUrl(body.invite_url), { message: "invite link is not a URL" }),
);

export const DraftProductSchema = /* @__PURE__ */ zod
  .pick(AdminCreateDraftProductAdminProducersProducerIdProductsPostResponse, {
    id: true,
    name: true,
    price_min: true,
    price_max: true,
    price_unit: true,
  })
  .check(zod.refine((row) => isFilled(row.name), { message: "product has no name" }));

/** The product after the admin set or cleared its source. */
export const AdminProductSourceSchema =
  AdminSetProductSourceAdminProducersProducerIdProductsProductIdSourcePutResponse;

/** Products that name a live business on the site: «אולי מבית» suggestions. */
export const AdminProductSourceSuggestionsSchema =
  AdminProductSourceSuggestionsAdminProducersProducerIdProductSourceSuggestionsGetResponse;

/** MEH-4238: what the AI read on a kashrut certificate (approval dialog). */
export const KashrutCertReadingSchema = ReadKashrutCertAdminKashrutReadCertPostResponse;

// MEH-4254: the package stamps waiting for review (/admin/kashrut).
export const PendingProductStampsSchema = ListPendingProductStampsAdminProductStampsGetResponse;

/** MEH-339: the admin's video review queue. */
export const PendingVideosSchema = ListPendingVideosAdminVideosPendingGetResponse;

export const AdminRequestsSchema = ListRequestsAdminRequestsGetResponse;
export const AdminTestimonialQueueSchema = AdminTestimonialQueueAdminTestimonialsGetResponse;

/** The site search, read by the admin's «מבית» picker for its businesses. */
export const SiteSearchSchema = SmartSearchSearchGetResponse;
