// @ts-check
/**
 * Module:   api-responses-business
 * Purpose:  One whole business (GET /producers/{id}), for the few screens that
 *           read it outside the business page.
 *           Same rules as lib/api-responses.js, which says why: every schema
 *           here is a generated one, never a hand-written field list.
 * WHY apart: a schema built from a generated one stays in every page that loads
 *           its module, with the whole schema behind it. In one file /producers
 *           downloaded the admin's answers too (MEH-4467, 29/12/2026).
 * Related:  lib/api-responses.js; ApiResponsesNoFieldLists.test.js holds all of them.
 */
import {
  GetProducerProducersProducerIdGetResponse,
} from "@/lib/generated/api.zod";

// The public group page reads the business's name, point and locations for its
// map — all of ProducerDetailOut, so the whole of it.
export const GroupBuyProducerDeliverySchema = GetProducerProducersProducerIdGetResponse;

// MEH-3755: the buyer's order page reads the business's name, slug and contact
// fields for its link and contact button.
export const OrderBusinessSchema = GetProducerProducersProducerIdGetResponse;

// 22/12/2026: the home «היכרות» band reads three of the business's products.
export const FeaturedBusinessSchema = GetProducerProducersProducerIdGetResponse;
