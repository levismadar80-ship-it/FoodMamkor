// @ts-check
"use client";

/**
 * RecipeForm — MEH-590 chunk 3/4 of the producer-recipes epic.
 *
 * Shared producer-recipe form for /producer/dashboard/recipes (create
 * via inline toggle) and /producer/dashboard/recipes/[id]/edit (PATCH).
 *
 * Pattern mirrored from frontend/components/HomeProductForm.jsx (single
 * image upload via POST /upload/image + react useState + showToast).
 * RTL-only logical properties per .claude/rules/rtl.md.
 *
 * Props:
 *   mode      — "create" | "edit"
 *   initial   — initial form values (for edit). When omitted, defaults to empty.
 *   onSaved   — callback(recipe) fired after a successful save.
 *   onCancel  — optional callback for a "Cancel" button.
 *
 * MEH-3740: create mode opens with «יש לכם מתכון כתוב?» (FormFillBox): a
 * pasted recipe fills the fields as a draft, and nothing is saved until the
 * owner presses the usual save. Every field carries a «?» (FieldHelpLabel)
 * whose text is recipes.form.help.<key>, the keys of
 * backend/app/data/form_maps/recipe.json.
 *
 * On REJECTED (Claude pre-check):
 *   The backend returns 400 with detail.error="recipe_rejected".
 *   The UI surfaces the reason inline; submit is re-enabled so the
 *   producer can edit and retry.
 */

import SubmitCancelRow from "@/components/SubmitCancelRow";
import { serverTextLimit } from "@/lib/server-text-limit";
import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { AI_CHECKED_TIMEOUT_MS, createOnce } from "@/lib/create-once";
import { withSeen } from "@/lib/use-seen";
import { detailToMessage, isUnverifiedEmailError } from "@/lib/errors";
import useImageUpload from "@/lib/image-upload";
import { showToast } from "@/lib/toast";
import { Leaf } from "@phosphor-icons/react";
import AiNotice from "@/components/AiNotice";
import Input from "@/components/ui/Input";
import Heading from "@/components/ui/Heading";
import Textarea from "@/components/ui/Textarea";
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import FieldHelpLabel from "@/components/FieldHelpLabel";
import FormFillBox from "@/components/FormFillBox";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { useChanged } from "@/lib/use-changed";
import { applyRecipeDraft } from "@/lib/recipe-draft";
import Checkbox from "@/components/ui/Checkbox";
import Pressable from "@/components/ui/Pressable";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190
import { SkeletonRows } from "@/components/Skeleton";

// MEH-1128 Wave B: single-line fields render via ui/Input; the textareas via
// ui/Textarea since MEH-4467.

const EMPTY = {
  title: "",
  description: "",
  ingredients: "",
  instructions: "",
  prep_time_min: "",
  cook_time_min: "",
  servings: "",
  image_url: "",
  product_ids: [],
};

function toInt(v) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

// MEH-3138: emailUnverified (from the page's useAuth) shows the verify notice
// up front, before the form is filled — same pattern as EventForm (MEH-2918).
/** @param {{ mode?: "create"|"edit", initial?: Record<string, unknown>, onSaved?: (recipe: object) => void, onCancel?: () => void, beforeCreate?: () => Promise<void>, emailUnverified?: boolean }} props */
export default function RecipeForm({ mode = "create", initial, onSaved, onCancel, beforeCreate, emailUnverified = false }) {
  const t = useTranslations("recipes.form");
  // MEH-848: shared generic error copy (collapsed from recipes.form.errors.generic).
  const tError = useTranslations("error");
  const tProducts = useTranslations("settings.products.errors");
  // MEH-1096: per-instance id prefix so label↔control ids never collide if two
  // RecipeForms ever mount on one page (modal + inline, etc.).
  const uid = useId();
  // Leaving the form unsaved keeps what she wrote; «ביטול» drops it.
  const [form, setForm, forgetForm] = useKeptDraft(`recipe:${initial?.id ?? "new"}`, { ...EMPTY, ...(initial || {}) });
  const changed = useChanged(form, { ...EMPTY, ...(initial || {}) });
  const [products, setProducts] = useState([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const { uploading, pick } = useImageUpload({ words: { failed: t("errors.upload_image_failed") }, onError: (m) => m && showToast.error(m) });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  // MEH-1164 B: verified-email 403 → resend CTA notice instead of a dead-end.
  // Create-only concern (the edit PATCH is not verified-gated), but the count is
  // harmless in edit mode since that path never raises it.
  // MEH-3138: used as the notice's `key`. Submit resets it to 0 and a 403 sets
  // it to 1, so every 403 re-mounts the notice as a fresh, focused alert.
  const [unverifiedHits, setUnverifiedHits] = useState(0);

  // Producer's own products for the multi-select picker.
  const [productsFailed, setProductsFailed] = useState(false);
  const [productsAttempt, setProductsAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    api
      .get("/producers/me/products")
      .then((r) => {
        if (!cancelled) setProducts(r.data || []);
      })
      .catch(() => {
        if (!cancelled) setProductsFailed(true);
      })
      .finally(() => {
        if (!cancelled) setProductsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productsAttempt]);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });
  const help = (key) => t(`help.${key}`);
  const onDraft = (draft) => setForm((f) => applyRecipeDraft(f, { draft, products }));

  const toggleProduct = (productId) => {
    const has = form.product_ids.includes(productId);
    setForm({
      ...form,
      product_ids: has
        ? form.product_ids.filter((id) => id !== productId)
        : [...form.product_ids, productId],
    });
  };

  const handleImageUpload = (e) => pick(e, (image_url) => setForm((f) => ({ ...f, image_url })));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setUnverifiedHits(0);
    setSubmitting(true);
    try {
      const payload = {
        title: form.title.trim(),
        description: form.description?.trim() || null,
        ingredients: form.ingredients.trim(),
        instructions: form.instructions.trim(),
        prep_time_min: toInt(form.prep_time_min),
        cook_time_min: toInt(form.cook_time_min),
        servings: toInt(form.servings),
        image_url: form.image_url || null,
        product_ids: form.product_ids,
      };
      const res =
        mode === "edit" && initial?.id
          ? await api.patch(`/producers/me/recipes/${initial.id}`, withSeen(payload, initial))
          : await Promise.resolve(beforeCreate?.()).then(() => createOnce("recipe", payload, (once) => api.post("/producers/me/recipes", payload, { ...once, timeout: AI_CHECKED_TIMEOUT_MS })));
      // MEH-4150: a recipe the AI approved is published at once.
      const createdToast =
        res.data?.moderation_status === "approved" ? t("toast_published") : t("toast_created");
      showToast.success(
        mode === "edit" ? t("toast_updated") : createdToast,
        mode === "edit" ? undefined : { icon: <Leaf size={18} /> },
      );
      forgetForm();
      onSaved?.(res.data);
    } catch (err) {
      const detail = err.response?.data?.detail;
      if (isUnverifiedEmailError(err)) {
        setUnverifiedHits((h) => h + 1);
      } else if (detail?.error === "recipe_rejected") {
        setError(detail.reason || t("errors.rejected_default"));
      } else if (typeof detail === "string") {
        setError(detail);
      } else if (detail?.code) {
        // MEH-1943 chunk 2: the {code, message, params} contract
        // (products_not_found). Pydantic's 422 array still goes generic.
        setError(detailToMessage(detail) || tError("generic"));
      } else {
        setError(tError("generic"));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-4"
    >
      {/* The edit page's title already says «עריכת מתכון». */}
      {mode !== "edit" && <Heading level={2} size={3}>{t("heading_create")}</Heading>}
      {/* The up-front notice is create-only: the edit PATCH is not gated.
          It comes before the fill box too (MEH-3138: above the first field). */}
      {(unverifiedHits > 0 || (emailUnverified && mode === "create")) && (
        <UnverifiedEmailNotice key={unverifiedHits} live={unverifiedHits > 0} focusOnMount={unverifiedHits > 0} />
      )}
      {mode === "create" && (
        <FormFillBox form="recipe" title={t("fill.title")} intro={t("fill.intro")} onDraft={onDraft} />
      )}

      {/* MEH-2015: the literal span in `label` is GONE — Input's required
          prop renders the marker. Keeping both is exactly the double-asterisk
          bug this ticket fixes, and this line reproduced it until the
          adversarial review caught it. */}
      <div>
      <FieldHelpLabel htmlFor={`${uid}recipe-title`} label={t("title_label")} help={help("title")} required testId="recipe-help-title" />
      <Input
        id={`${uid}recipe-title`}
        required
        minLength={3}
        {...serverTextLimit(FORM_SHARED.field_max.ProducerRecipeBase.title)}
        value={form.title}
        onChange={set("title")}
      />
      </div>

      <div>
        <FieldHelpLabel htmlFor={`${uid}recipe-description`} label={t("description_label")} help={help("description")} testId="recipe-help-description" />
        <Textarea
          id={`${uid}recipe-description`}
          {...serverTextLimit(SHARED.description_max)}
          rows={2}
          value={form.description}
          onChange={set("description")}
          className="resize-none"
        />
      </div>

      <div>
        <FieldHelpLabel htmlFor={`${uid}recipe-ingredients`} label={t("ingredients_label")} help={help("ingredients")} required testId="recipe-help-ingredients" />
        <Textarea
          id={`${uid}recipe-ingredients`}
          {...serverTextLimit(SHARED.recipe_ingredients_max)}
          required
          minLength={10}
          rows={6}
          value={form.ingredients}
          onChange={set("ingredients")}
          className="resize-y"
          placeholder={t("ingredients_placeholder")}
        />
        <p className="mt-1 text-xs text-fg-muted"><span dir="ltr" className="numeric">{form.ingredients.length}/{SHARED.recipe_ingredients_max}</span></p>
      </div>

      <div>
        <FieldHelpLabel htmlFor={`${uid}recipe-instructions`} label={t("instructions_label")} help={help("instructions")} required testId="recipe-help-instructions" />
        <Textarea
          id={`${uid}recipe-instructions`}
          {...serverTextLimit(SHARED.recipe_instructions_max)}
          required
          minLength={10}
          rows={8}
          value={form.instructions}
          onChange={set("instructions")}
          className="resize-y"
          placeholder={t("instructions_placeholder")}
        />
        <p className="mt-1 text-xs text-fg-muted"><span dir="ltr" className="numeric">{form.instructions.length}/{SHARED.recipe_instructions_max}</span></p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* text-end keeps the digit alignment of the old baseInput inside
            these dir="ltr" fields (end resolves to the same side in LTR). */}
        <div>
        <FieldHelpLabel htmlFor={`${uid}recipe-prep-time`} label={t("prep_time_label")} help={help("prep_time_min")} testId="recipe-help-prep_time_min" />
        <Input
          id={`${uid}recipe-prep-time`}
          type="number"
          min={FORM_SHARED.field_range.ProducerRecipeBase.prep_time_min.min}
          max={FORM_SHARED.field_range.ProducerRecipeBase.prep_time_min.max}
          value={form.prep_time_min}
          onChange={set("prep_time_min")}
          className="text-end"
          dir="ltr"
        />
        </div>
        <div>
        <FieldHelpLabel htmlFor={`${uid}recipe-cook-time`} label={t("cook_time_label")} help={help("cook_time_min")} testId="recipe-help-cook_time_min" />
        <Input
          id={`${uid}recipe-cook-time`}
          type="number"
          min={FORM_SHARED.field_range.ProducerRecipeBase.cook_time_min.min}
          max={FORM_SHARED.field_range.ProducerRecipeBase.cook_time_min.max}
          value={form.cook_time_min}
          onChange={set("cook_time_min")}
          className="text-end"
          dir="ltr"
        />
        </div>
        <div>
        <FieldHelpLabel htmlFor={`${uid}recipe-servings`} label={t("servings_label")} help={help("servings")} testId="recipe-help-servings" />
        <Input
          id={`${uid}recipe-servings`}
          type="number"
          min={FORM_SHARED.field_range.ProducerRecipeBase.servings.min}
          max={FORM_SHARED.field_range.ProducerRecipeBase.servings.max}
          value={form.servings}
          onChange={set("servings")}
          className="text-end"
          dir="ltr"
        />
        </div>
      </div>

      <div>
        {/* MEH-1096: group heading, not a control label — the file input below
            is labelled by its own wrapping <label>, so this stays a <span> to
            avoid an orphan-label / multiple-labels a11y violation. */}
        <FieldHelpLabel label={t("image_label")} help={help("image_url")} testId="recipe-help-image_url" />
        {form.image_url ? (
          <div className="flex items-center gap-3">
            {/* raw img: upload preview, same mixed provenance as EventForm (upload.py:115). */}
            {/* MEH-2033: NOT alt="" — there is no live region for upload
                success, so the preview appearing IS the success state; an
                empty alt announces nothing (same reasoning as EventForm:379). */}
            {/* eslint-disable-next-line @next/next/no-img-element -- a form preview Cloudinary already sized; next/image would resize it a second time */}
            <img
              src={optimizeCloudinary(form.image_url, { width: 320 })}
              alt={t("image_label")}
              className="w-24 h-24 object-cover rounded-sm border border-border"
            />
            <Pressable
              type="button"
              onClick={() => setForm({ ...form, image_url: "" })}
              className="inline-flex items-center min-h-touch min-w-touch md:min-h-8 md:min-w-8 text-sm text-danger-600 underline decoration-[1.5px] underline-offset-[5px] decoration-danger-600/35 hover:decoration-current"
            >
              {t("image_remove")}
            </Pressable>
          </div>
        ) : (
          <label className="inline-flex items-center text-sm border border-dashed border-border rounded-sm px-4 py-3 cursor-pointer hover:bg-green-50 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary">
            {/* MEH-2033: sr-only + focus-within — keyboard reachability, the
                MEH-2031 pattern. */}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              disabled={uploading}
              onChange={handleImageUpload}
            />
            {uploading ? t("image_uploading") : t("image_upload")}
          </label>
        )}
      </div>

      <div>
        {/* MEH-1096: group heading for the checkbox list — each checkbox is
            labelled by its own wrapping <label>, so this is a <span>, not an
            orphan control label. */}
        <FieldHelpLabel label={t("related_products_label")} help={help("product_ids")} testId="recipe-help-product_ids" />
        <p className="mb-1 text-xs text-fg-muted">{t("related_products_hint")}</p>
        {productsLoading ? (
          <SkeletonRows rowClassName="py-1" className="border border-border rounded-sm p-2 bg-green-50" label={t("products_loading")} />
        ) : productsFailed ? (
          <ListLoadError
            message={tProducts("load_failed")}
            onRetry={() => {
              setProductsFailed(false);
              setProductsLoading(true);
              setProductsAttempt((n) => n + 1);
            }}
            testId="recipe-products-error"
            className="py-2"
          />
        ) : products.length === 0 ? (
          <p className="text-sm text-fg-muted">
            {t("no_products")}
          </p>
        ) : (
          <ul className="space-y-1 max-h-48 overflow-y-auto border border-border rounded-sm p-2 bg-green-50">
            {products.map((p) => (
              <li key={p.id}>
                <Checkbox
                  className="flex items-center gap-2 text-sm py-1"
                  checked={form.product_ids.includes(p.id)}
                  onChange={() => toggleProduct(p.id)}
                >
                  <span>{p.name}</span>
                </Checkbox>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error && (
        <InlineMessage>
          {error}
        </InlineMessage>
      )}

      <AiNotice kind="experience" testId="recipe-collection-notice" />

      <SubmitCancelRow
        submitLabel={submitting ? t("submit_saving") : t("submit")}
        disabled={submitting || uploading}
        cancelLabel={t("cancel")}
        beforeCancel={forgetForm}
        changed={changed}
        onCancel={onCancel}
      />
    </form>
  );
}
