// @ts-check
/**
 * Module:   api-responses-saved
 * Purpose:  The rows of /favorites besides the businesses.
 *           Same rules as lib/api-responses.js, which says why: every schema
 *           here is a generated one, never a hand-written field list.
 * WHY apart: a schema built from a generated one stays in every page that loads
 *           its module, with the whole schema behind it. In one file /producers
 *           downloaded the admin's answers too (MEH-4467, 29/12/2026).
 * Related:  lib/api-responses.js; ApiResponsesNoFieldLists.test.js holds all of them.
 */
import * as zod from "zod/mini";
import { rowOf } from "@/lib/api-responses";
import {
  GetSavedUsersMeSavedGetResponse,
} from "@/lib/generated/api.zod";

// The envelope loosens the three generated row lists to `unknown`, so a bad row
// is dropped by the page (savedItems.js keepValid) instead of failing the whole
// response. `safeExtend` replaces existing generated keys (plain `extend` refuses: the
// generated schema carries a `describe` check); it adds none.
// (The cast: safeExtend's types demand the replacement be assignable to the
// row type, which `unknown` is not, by design — the runtime does exactly this.)
export const SavedItemsResponseSchema = /* @__PURE__ */ zod.safeExtend(/** @type {any} */ (GetSavedUsersMeSavedGetResponse), {
  recipes: zod.array(zod.unknown()),
  events: zod.array(zod.unknown()),
  experiences: zod.array(zod.unknown()),
});

export const SavedRecipeSchema = /* @__PURE__ */ rowOf(GetSavedUsersMeSavedGetResponse, "recipes");

export const SavedEventSchema = /* @__PURE__ */ rowOf(GetSavedUsersMeSavedGetResponse, "events");

export const SavedExperienceSchema = /* @__PURE__ */ rowOf(GetSavedUsersMeSavedGetResponse, "experiences");
