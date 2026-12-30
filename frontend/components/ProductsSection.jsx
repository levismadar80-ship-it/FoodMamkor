// @ts-check
/**
 * Module:   ProductsSection
 * Purpose:  Producer-self CRUD editor for their product catalog (name, price
 *           range, diet flags, image). Self-fetching card — no props.
 * Touches:  /producers/me/products (GET/POST/PUT/DELETE), /upload/image.
 * Does NOT: own the product schema (backend/app/routers/producer_me.py:879-950)
 *           and does NOT edit profile fields (see edit/page.js CategoriesCard /
 *           ImagesCard / LocationCard for the PUT /producers/me editors).
 * Related:  app/[locale]/producer/dashboard/edit/page.js (mount site),
 *           components/ui/EmptyState.jsx, lib/errors.js (detailToMessage).
 * History:  MEH-776 (UIS-026 delete guard); MEH-999 follow-up (extracted from
 *           settings/page.jsx and mounted in the edit tab — was defined but
 *           never rendered); MEH-1809 (unified submit validation: all field
 *           errors computed together, rendered inline via ui/Input, focus to
 *           the first invalid field — replaced the one-at-a-time setError chain);
 *           MEH-3430 (mounts MenuImport — upload a menu, review, publish);
 *           MEH-4425 (mounts CatalogSync — import from a Google Sheet or CSV).
 */
"use client";

import { MARKET } from "@/lib/site-region";  // MEH-4468: the market's currency sign
import { OrganicHint, PriceVatHint } from "@/components/dashboard/ListingHints";
import { useEffect, useMemo, useRef, useState } from "react";
// MEH-2491: focus trap + return for the two confirm dialogs below.
import Dialog from "@/components/ui/Dialog";
import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { CaretDown, Package, Plus, Star, X } from "@phosphor-icons/react";
import api from "@/lib/api";
import useImageUpload from "@/lib/image-upload";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { useUndoDelete } from "@/lib/use-undo-delete";
import AlertReachLine from "@/components/producer/AlertReachLine"; // MEH-4281
// MEH-1140: canonical shekel format ("35\u00A0₪", MEH-3816) — one owner in lib/utils.
import { ownPrice } from "@/components/dashboard/ProductDiscountField";
import ProductVariantsField from "@/components/dashboard/ProductVariantsField";  // MEH-3617
import { weekdaysMissing } from "@/components/dashboard/ProductWeekdaysField"; // MEH-3618
import ProductPhotosPanel from "@/components/dashboard/ProductPhotosPanel";
import ProductDietPanel from "@/components/dashboard/ProductDietPanel"; // MEH-4237
import ProductMoreFields, { detailPayload } from "@/components/dashboard/ProductMoreFields"; // MEH-4007
import { stampPayload } from "@/components/dashboard/PackagingStampField"; // MEH-4254
import { costErrors, costFormFields, costPayload } from "@/components/dashboard/ProductCostFields"; // MEH-3962
import { seasonBackwards, seasonOver, seasonPayload } from "@/components/dashboard/ProductSeasonField";
import { formatEventDate } from "@/lib/format-date";
import useIsraelToday from "@/lib/use-israel-today";
import ProductPrice from "@/components/ProductPrice";
import { priceLabelText } from "@/lib/utils"; // MEH-3076
import EmptyState from "@/components/ui/EmptyState";
import Heading from "@/components/ui/Heading";
import { Link } from "@/i18n/navigation";
import InlineMessage from "@/components/ui/InlineMessage";
import revealOnMount from "@/lib/reveal-on-mount";
import AdminRowMenu from "@/components/admin/AdminRowMenu"; // MEH-4821
import MenuImport, { STRIP_UNTIL } from "@/components/MenuImport";
import { clearPendingImport, usePendingImport } from "@/lib/signup-import"; // MEH-297
import CatalogSync from "@/components/CatalogSync";
import ProductOrganizer from "@/components/ProductOrganizer";
import OptionGroupsPanel from "@/components/dashboard/options/OptionGroupsPanel"; // MEH-4572
import ProductOptionGroupsField from "@/components/dashboard/options/ProductOptionGroupsField"; // MEH-4572
import { orderProducts } from "@/lib/product-display-order";
import { hasNumericPrice } from "@/lib/product-price";
import Input from "@/components/ui/Input";
import ProductDescriptionSuggest from "@/components/ProductDescriptionSuggest"; // MEH-3479
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";
import ListLoadError from "@/components/ui/ListLoadError";
import { SkeletonList } from "@/components/Skeleton";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190
import { sharePageFor } from "@/lib/discount-share";
import { useSeen, withSeen } from "@/lib/use-seen";
import { scrollBehavior } from "@/lib/reduced-motion";
import { clearFieldError } from "@/lib/field-setter";
import OptionalMark from "@/components/ui/OptionalMark";
import RequiredNote from "@/components/ui/RequiredNote";
import SHARED from "@/lib/server-constants.json";


// MEH-1809: unified submit-validation — every required/range check runs
// together (not one-at-a-time via a setError chain) and lands on its field.
const SKELETON_MAX = 6;
const PRODUCT_FIELD_ORDER = ["name", "price_min", "price_max", "cost_materials", "cost_labour"];
const PRODUCT_FIELD_ID_SUFFIX = { name: "name", price_min: "price-min", price_max: "price-max", cost_materials: "cost-materials", cost_labour: "cost-labour" };

function validateProductForm(f, tErr) {
  /** @type {Record<string, string>} */
  const errors = {};
  if (!f.name.trim()) errors.name = tErr("name_required");
  // MEH-2924: the price may be left empty — the page then says «מחיר משתנה
  // לפי עונה». Only «עד» without «מ-» is incomplete: a range needs its floor.
  if (f.price_min === "") {
    if (f.price_max !== "") errors.price_min = tErr("price_required");
  } else {
    const minNum = Number(f.price_min);
    if (minNum < SHARED.product_price_min) errors.price_min = tErr("price_min_too_low");
    else if (minNum > SHARED.product_price_max) errors.price_min = tErr("price_too_high");
  }
  if (f.price_max !== "") {
    const maxNum = Number(f.price_max);
    if (maxNum > SHARED.product_price_max) errors.price_max = tErr("price_too_high");
    else if (f.price_min !== "" && maxNum < Number(f.price_min)) errors.price_max = tErr("price_max_below_min");
  }
  return { ...errors, ...costErrors(f, tErr) }; // MEH-3962: the field shows its own message
}

// Scroll + focus the first invalid field in form order (GOV.UK pattern).
function focusFirstInvalidProductField(errors, idPrefix) {
  const first = PRODUCT_FIELD_ORDER.find((field) => errors[field]);
  if (!first) return;
  const el = document.getElementById(`${idPrefix}-${PRODUCT_FIELD_ID_SUFFIX[first]}`);
  el?.focus();
  el?.scrollIntoView?.({ behavior: scrollBehavior(), block: "center" });
}

// MEH-3261: the backend's own Hebrew sentence for a refused save (409 cap,
// 422 AI REJECTED). A Pydantic 422 carries a list, which yields null here.
function serverSentence(err) {
  const status = err?.response?.status;
  if (status !== 409 && status !== 422) return null;
  return detailToMessage(err.response.data?.detail);
}

// MEH-1116: `embedded` drops the card chrome + heading (the edit-tab accordion
// header owns them); `onCountChange` reports the live product count up for the
// accordion's one-line summary. Display-only props — save logic untouched.
// Default (no props) rendering is byte-identical to before.
// MEH-2094: `topProductName` + `onTopProductChange` move the signature-product
// choice OUT of a free-text field (edit/cards.jsx PricingCard) and INTO the row
// of the product it names — the string is now COPIED from a product the owner
// already owns instead of retyped. Same column (producers.top_product_name),
// same PUT /producers/me, no schema change (MEH-1564 owns the FK; this only
// makes its future backfill a trivial JOIN).
//
// The value is NOT held in local state on purpose: the mount site (edit/page.js)
// owns `profile`, and its completeness checklist reads `profile.top_product_name`
// (page.js:596/:627/:866). Driving the toggle from the prop and patching upward
// keeps one owner, so marking a product updates the checklist in the same tick
// instead of leaving it stale until reload.
/**
 * @typedef {{
 *   id?: string,
 *   name: string, description: string, image_url: string,
 *   price_min: string | number, price_max: string | number, price_unit: string,
 *   is_gluten_free: boolean, is_vegan: boolean, is_vegetarian: boolean,
 *   is_lactose_free: boolean, is_no_added_sugar: boolean,
 *   ingredients: string, allergens: string[], may_contain: string[], storage_info: string,
 *   gluten_detail: string, nuts_detail: string, no_allergens: boolean,
 *   available_weekdays: number | null,
 *   available_from: string | null,
 *   available_until: string | null,
 *   packaging_supervisor: string, packaging_stamp_url: string,
 *   packaging_stamp_status: "pending" | "approved" | "rejected" | null,
 * }} ProductForm
 */
/**
 * @param {{
 *   embedded?: boolean,
 *   expectedCount?: number,
 *   onCountChange?: (count: number) => void,
 *   topProductName?: string | null,
 *   topProductId?: string | number | null,
 *   onTopProductChange?: ((change: { top_product_id: string | number | null, top_product_name: string | null }) => void) | null,
 *   takesOrders?: boolean,
 *   onDelivery?: ((rows: import("@/lib/menu-delivery").DeliveryRow[]) => void) | null,
 *   onOpenDelivery?: (() => void) | null,
 *   accountEmail?: string | null,
 *   hasWorkshops?: boolean,
 *   sharePage?: import("@/components/dashboard/DiscountShare").SharePage | null,
 *   photosAsked?: boolean,
 *   live?: boolean,
 * }} [props]
 */
export default function ProductsSection({
  embedded = false,
  // How many products the page already knows of: the rows held while they load.
  expectedCount = 0,
  onCountChange,
  topProductName = null,
  // MEH-2137 chunk 3: the vote by IDENTITY. Nullable on purpose — the chunk-1
  // backfill deliberately left it NULL wherever the legacy name matched two
  // products or none, so a producer whose data was ambiguous keeps the exact
  // behaviour she has today rather than having one of her rows picked for her.
  topProductId = null,
  onTopProductChange = null,
  // MEH-4572: add-ons are picked only in a site order, so they show only then.
  takesOrders = false,
  // MEH-4590: delivery rows found in a catalog go to the delivery card.
  onDelivery = null,
  onOpenDelivery = null,
  accountEmail = null,
  hasWorkshops = false, // MEH-4467: she already found the other way to start
  sharePage = null, // MEH-4896: the public page a message about a discount links to
  photosAsked = false, // MEH-4467: #product-photos led here, the photo list starts open
  live = false, // the shop is public
} = {}) {
  const t = useTranslations("settings.products");
  const tForm = useTranslations("settings.products.form");
  const tErr = useTranslations("settings.products.errors");
  const tCommon = useTranslations("a11y");
  const tNav = useTranslations("dashboard.producer.nav"); // «עריכה»
  const tQ = useTranslations("dashboard.producer.questions"); // «אפשרויות עבור: …»
  const tPrice = useTranslations("product_price"); // MEH-2924
  const locale = useLocale();
  const today = useIsraelToday();
  // MEH-4467: every row the server has; a deleted one is only hidden until its
  // DELETE is sent, so a list that loads meanwhile cannot bring it back.
  const [rows, setProducts] = useState(null);
  const [goneIds, setGoneIds] = useState(/** @type {string[]} */ ([]));
  const products = useMemo(() => rows && rows.filter((p) => !goneIds.includes(p.id)), [rows, goneIds]);
  // MEH-297: products a new owner imported at signup, waiting for her review.
  // MEH-4590: and where they came from (a Wolt read shows the Wolt notes).
  const signupImport = usePendingImport(accountEmail);
  const signupRows = signupImport?.rows ?? null;
  const [cameFromSignup, setCameFromSignup] = useState(false);
  if (signupRows && !cameFromSignup) setCameFromSignup(true);
  const [adding, setAdding] = useState(false);
  // MEH-4821: past the first products the ways to import are closed until asked for.
  const [importOpen, setImportOpen] = useState(false);
  const manyProducts = (products?.length ?? 0) > STRIP_UNTIL;
  const [justAddedId, setJustAddedId] = useState(/** @type {unknown} */ (null));
  const [form, setForm] = useState({ name: "", description: "", image_url: "", price_min: "", price_max: "", price_unit: "unit", is_gluten_free: false, is_vegan: false, is_vegetarian: false, is_lactose_free: false, is_no_added_sugar: false, ingredients: "", allergens: [], may_contain: [], storage_info: "", gluten_detail: "", nuts_detail: "", no_allergens: false, available_weekdays: null, available_from: null, available_until: null });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Where the error is written: beside what failed. Above the list it moved an
  // owner with many products a long way from the photo or the button she pressed.
  const [errorAt, setErrorAt] = useState("list");
  const fail = (/** @type {string} */ at, /** @type {string} */ text) => {
    setErrorAt(at);
    setError(text);
  };
  const errorLine = (/** @type {string} */ at, className = "") =>
    error && errorAt === at && <InlineMessage ref={revealOnMount} className={className}>{error}</InlineMessage>;
  const [formErrors, setFormErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [editingId, setEditingId] = useState(null);
  const seen = useSeen(null); // MEH-3625: the product as it was when its edit form opened
  const [editForm, setEditForm] = useState(/** @type {Partial<ProductForm>} */ ({}));
  const [editFormErrors, setEditFormErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [savingEdit, setSavingEdit] = useState(false);
  const undoDelete = useUndoDelete();
  const [confirmDelete, setConfirmDelete] = useState(null); // MEH-1447: { id, name } | null
  // MEH-2137 chunk 3: the duplicate-name confirm, as a state flag rather than
  // `window.confirm`. The native dialog is suppressible — and this one gates a
  // CREATE, so a suppressed dialog returns false and the product silently is
  // never added. Every other `window.confirm` in this app guards a DELETE,
  // where false is the safe answer; here it is the destructive one. Same
  // direction MEH-1250 already took in GroupBuyDetailClient.
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  // MEH-1261 F1: a failed catalog fetch is NOT an empty catalog. `loadError`
  // renders a distinct error card + retry instead of the "no products yet"
  // EmptyState; `reloadKey` re-fires the mount fetch on retry.
  // Which `reloadKey` the last catalog read answered, and whether it failed:
  // loading and the error are derived from it, never reset in the effect.
  const [settled, setSettled] = useState({ key: -1, failed: false });
  // MEH-1976: product id → the image src that failed to load. A map rather
  // than a boolean because the thumbs render inside a .map(); one shared flag
  // would blank every sibling when a single image 401s (MEH-1925).
  const [failedThumbs, setFailedThumbs] = useState({});
  const [reloadKey, setReloadKey] = useState(0);
  const loading = settled.key !== reloadKey;
  const loadError = !loading && settled.failed;
  // MEH-2094: id of the row whose top-product PUT is in flight (disables that
  // one toggle only — a shared boolean would freeze every sibling, the
  // MEH-1976 failedThumbs lesson applied to a different control).
  const [topSavingId, setTopSavingId] = useState(null);

  // MEH-2137 chunk 3 — the FK the MEH-2094 comment below was waiting for.
  // ID FIRST, name only as a fallback, and the order is the whole fix:
  // two products called «לחם» (₪44 and ₪57) BOTH lit up under the name match
  // (observed by Sapir, 20/08) because a display string cannot distinguish
  // them. An id can.
  //
  // The name branch is NOT dead code and must not be deleted: `top_product_id`
  // is NULL for every row the chunk-1 backfill refused to guess at (two
  // matches or none), and for those producers the legacy column is still the
  // only signal there is. They keep exactly today's behaviour — including the
  // double badge — until they re-pick, which now writes an id. Deleting the
  // fallback would blank a badge those producers can currently see.
  //
  // MEH-2094 LEGACY SAFETY, still in force for that fallback path: the match
  // is exact-after-trim and read-only. A stored top_product_name naming NO
  // current product simply marks no row — never cleared, never migrated,
  // never auto-repaired, and no request is sent on render. It mirrors the
  // public page's matcher (ProducerSections.jsx), so a row marked here is
  // exactly a row the public page features.
  const normalizedTop = (topProductName || "").trim();
  const isTopProduct = (product) =>
    topProductId != null
      ? product.id === topProductId
      : normalizedTop !== "" && (product.name || "").trim() === normalizedTop;

  // Radio semantics: marking B replaces A (one column, one value), and marking
  // the already-marked row clears it to null.
  const handleToggleTop = async (product) => {
    if (!onTopProductChange) return;
    // Single-flight. The `disabled` attribute below already blocks this in the
    // UI; the guard is here too because `disabled` is a rendering concern and
    // this is a correctness one — a second write must not start while the
    // first can still revert on top of it.
    if (topSavingId !== null) return;
    const previousName = topProductName ?? null;
    const previousId = topProductId ?? null;
    // MEH-2137 chunk 3: the request now carries the ID. The backend is the
    // single writer of the legacy name (producer_me.py syncs it from the
    // chosen product), so the optimistic patch mirrors what the server will
    // do rather than inventing a second writer on the client.
    const clearing = isTopProduct(product);
    const nextId = clearing ? null : product.id;
    const nextName = clearing ? null : product.name;
    setError("");
    setTopSavingId(product.id);
    // Optimistic: patch upward first so the row and the completeness checklist
    // both move immediately.
    onTopProductChange({ top_product_id: nextId, top_product_name: nextName });
    try {
      await api.put("/producers/me", { top_product_id: nextId });
    } catch (err) {
      // MEH-1261 F1 family: never fail open. Put the previous value back AND
      // say so — a toggle that silently snaps back reads as a UI bug. BOTH
      // fields revert: reverting only one leaves the row and the checklist
      // disagreeing about which product is featured.
      onTopProductChange({
        top_product_id: previousId,
        top_product_name: previousName,
      });
      fail("list", detailToMessage(err?.response?.data?.detail) || tErr("top_product_failed"));
    } finally {
      setTopSavingId(null);
    }
  };

  useEffect(() => {
    let alive = true;
    // A delete still waiting for «ביטול» goes first, or the list brings it back.
    const load = async () => {
      await undoDelete.flush();
      return await api.get("/producers/me/products");
    };
    load()
      .then((r) => {
        if (!alive) return;
        setProducts(orderProducts(r.data || [])); // MEH-3055: owner order
        setSettled({ key: reloadKey, failed: false });
      })
      .catch(() => {
        if (alive) setSettled({ key: reloadKey, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [reloadKey, undoDelete]);

  // MEH-1116: single reporting point — fires on fetch, add, and delete alike.
  useEffect(() => {
    if (products !== null) onCountChange?.(products.length);
  }, [products, onCountChange]);

  const uploadOptions = (/** @type {string} */ at) => ({
    words: { failed: tErr("upload_failed_fallback"), type: tErr("upload_type"), size: tErr("upload_size") },
    // The form was left meanwhile: a toast, so the line of another product's form stays clean.
    onError: (/** @type {string | null} */ m, /** @type {() => boolean} */ stillOpen) => (stillOpen() ? fail(at, m ?? "") : showToast.error(m)),
  });
  const { uploading, pick } = useImageUpload({ ...uploadOptions("new photo"), form: adding });
  const { uploading: editUploading, pick: pickEdit } = useImageUpload({ ...uploadOptions("edit photo"), form: editingId });

  // MEH-1261 F3: no auto-persist here (unlike the edit form) — the product
  // doesn't exist yet, so there is nothing to PUT until the Add submit
  // creates it. Closing the form discards the whole draft, image included.
  const handleImageUpload = (e) => pick(e, (image_url) => setForm((f) => ({ ...f, image_url })));

  const handleAdd = async (e) => {
    e.preventDefault();
    const errors = validateProductForm(form, tErr);
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      focusFirstInvalidProductField(errors, "new-product");
      return;
    }
    setFormErrors({});
    if (weekdaysMissing(form.available_weekdays) || seasonBackwards(form)) return; // MEH-3618: the field already says why, beside the chips

    // MEH-2137 chunk 3: SOFT duplicate-name confirm. Two products may
    // legitimately share a name (מחמצת and כוסמין can both be «לחם»), which is
    // precisely why the featured-product vote moved to an id in this ticket —
    // so this must never BLOCK the create. It only makes the duplicate visible
    // at the one moment the owner can still choose a clearer name, because a
    // catalog of identical labels is confusing to a buyer even once the badge
    // is unambiguous. Declining leaves the form filled, nothing is sent.
    const dupe = (products || []).some(
      (p) => (p.name || "").trim() === form.name.trim(),
    );
    if (dupe) {
      setConfirmDuplicate(true);
      return;
    }
    await submitAdd();
  };

  // The half of the create that runs once the name question is settled — called
  // directly when the name is unique, and from the dialog's confirm when it is
  // not. Validation already ran in `handleAdd`; this never re-gates.
  const submitAdd = async () => {
    // MEH-2924: an empty price posts null, never Number("") === 0.
    const minNum = form.price_min === "" ? null : Number(form.price_min);
    const maxNum = form.price_max === "" ? null : Number(form.price_max);
    setSaving(true);
    setError("");
    try {
      const body = {
        name: form.name.trim(),
        description: form.description || null,
        image_url: form.image_url || null,
        price_min: minNum,
        price_max: maxNum,
        price_unit: form.price_unit || "unit",  // MEH-2936
        is_gluten_free: form.is_gluten_free,
        is_vegan: form.is_vegan,
        is_vegetarian: form.is_vegetarian,
        is_lactose_free: form.is_lactose_free,
        is_no_added_sugar: form.is_no_added_sugar,  // MEH-1934
        // MEH-2662: blank → null; the backend also collapses [] to null.
        ingredients: form.ingredients.trim() || null,
        allergens: form.allergens.length ? form.allergens : null,
        may_contain: form.may_contain.length ? form.may_contain : null, // MEH-3439
        storage_info: form.storage_info.trim() || null, // MEH-3444
        ...stampPayload(form), // MEH-4254
        ...costPayload(form), // MEH-3962
        ...detailPayload(form), // MEH-3442
        no_allergens: !!form.no_allergens, // MEH-3445
        available_weekdays: form.available_weekdays ?? null, // MEH-3618
        ...seasonPayload(form),
      };
      const deleting = undoDelete.flush(); // the server counts the row until then
      if (deleting) await deleting;
      const r = await api.post("/producers/me/products", body);
      setProducts((p) => [...(p || []), r.data]);
      setJustAddedId(r.data.id);
      setForm({ name: "", description: "", image_url: "", price_min: "", price_max: "", price_unit: "unit", is_gluten_free: false, is_vegan: false, is_vegetarian: false, is_lactose_free: false, is_no_added_sugar: false, ingredients: "", allergens: [], may_contain: [], storage_info: "", gluten_detail: "", nuts_detail: "", no_allergens: false, available_weekdays: null, available_from: null, available_until: null });
      setAdding(false);
      showToast.success(t("toast_added")); // MEH-1446
    } catch (err) {
      // MEH-3022: the per-business cap answers 409 with the approved Hebrew
      // sentence — show it instead of the generic "save failed".
      // MEH-3261: so does the AI check's 422 (REJECTED) on an approved business.
      fail("new", serverSentence(err) || tErr("save_failed"));
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (product) => {
    seen.open(product);
    setEditingId(product.id);
    setEditForm({
      id: product.id, // whose values these are
      name: product.name,
      description: product.description || "",
      image_url: product.image_url || "",
      price_min: product.price_min != null ? String(Number(product.price_min)) : "",
      price_max: product.price_max != null ? String(Number(product.price_max)) : "",
      price_unit: product.price_unit || "unit",  // MEH-2936
      is_gluten_free: !!product.is_gluten_free,
      is_vegan: !!product.is_vegan,
      is_vegetarian: !!product.is_vegetarian,
      is_lactose_free: !!product.is_lactose_free,
      is_no_added_sugar: !!product.is_no_added_sugar,  // MEH-1934
      ingredients: product.ingredients || "",  // MEH-2662
      allergens: product.allergens || [],
      may_contain: product.may_contain || [], // MEH-3439
      storage_info: product.storage_info || "", // MEH-3444
      packaging_supervisor: product.packaging_supervisor || "", // MEH-4254
      packaging_stamp_url: product.packaging_stamp_url || "",
      packaging_stamp_status: product.packaging_stamp_status ?? null,
      gluten_detail: product.gluten_detail || "", // MEH-3442
      nuts_detail: product.nuts_detail || "",
      no_allergens: !!product.no_allergens, // MEH-3445
      available_weekdays: product.available_weekdays ?? null, // MEH-3618
      ...seasonPayload(product),
      ...costFormFields(product), // MEH-3962
    });
    setError("");
    setEditFormErrors({});
  };

  // A row's late answer (its stamp photo still going up) changes only its own form.
  const setFormOf = (/** @type {any} */ id) => (/** @type {(f: any) => any} */ next) =>
    setEditForm((f) => (f.id === id ? next(f) : f));

  const cancelEdit = () => {
    setEditingId(null);
    setError("");
    setEditFormErrors({});
  };

  const handleEditImageUpload = (e) =>
    pickEdit(e, async (image_url, stillOpen) => {
      // The photo is saved on the product that was open when it was picked. The
      // form, its opening values and its error line may belong to another one by now.
      setFormOf(editingId)((f) => ({ ...f, image_url }));
      // MEH-1261 F3: kill the upload≠save trap on the edit form — the image
      // used to persist only on the explicit Save, so closing via X orphaned
      // the upload and the change looked lost. Auto-persist the image alone
      // (partial PUT — name/price edits stay behind the explicit Save, and
      // removal keeps the explicit-Save intent too).
      // REUSES: edit/cards.jsx ImagesCard uploadFiles (MEH-1236, PR #1787).
      try {
        const image = { image_url };
        const body = stillOpen() ? seen.add(image) : withSeen(image, products.find((x) => x.id === editingId));
        const saved = await api.put(`/producers/me/products/${editingId}`, body);
        if (stillOpen()) seen.saved(image, saved);
        setProducts((p) => p.map((x) => (x.id === editingId ? saved.data : x)));
      } catch {
        // Uploaded to Cloudinary but the product save failed — the form still
        // holds the image (dirty), so the explicit Save can retry. Never silent.
        if (stillOpen()) fail("edit photo", tErr("image_autosave_failed"));
        else showToast.error(tErr("upload_failed_fallback")); // no «שמירה» to press any more
      }
    });

  const handleEdit = async (productId, e) => {
    e.preventDefault();
    // With options the cost is on each of them: the product's own two fields are not on the screen.
    const hasOptions = Boolean(products.find((x) => x.id === productId)?.variants?.length);
    const errors = validateProductForm(
      { ...editForm, ...(hasOptions && { cost_materials: "", cost_labour: "" }), name: editForm.name || "", price_min: editForm.price_min ?? "", price_max: editForm.price_max ?? "" },
      tErr,
    );
    if (Object.keys(errors).length > 0) {
      setEditFormErrors(errors);
      focusFirstInvalidProductField(errors, `edit-product-${productId}`);
      return;
    }
    setEditFormErrors({});
    // MEH-2924: clearing the price stores null (ProductUpdate allows it).
    const minNum =
      editForm.price_min === "" || editForm.price_min === null || editForm.price_min === undefined ? null : Number(editForm.price_min);
    const maxNum = editForm.price_max === "" ? null : Number(editForm.price_max);
    if (weekdaysMissing(editForm.available_weekdays) || seasonBackwards(editForm)) return; // MEH-3618: the field already says why, beside the chips
    setSavingEdit(true);
    setError("");
    try {
      const body = {
        name: editForm.name.trim(),
        description: editForm.description || null,
        image_url: editForm.image_url || null,
        price_min: minNum,
        price_max: maxNum,
        price_unit: editForm.price_unit || "unit",  // MEH-2936
        is_gluten_free: !!editForm.is_gluten_free,
        is_vegan: !!editForm.is_vegan,
        is_vegetarian: !!editForm.is_vegetarian,
        is_lactose_free: !!editForm.is_lactose_free,
        is_no_added_sugar: !!editForm.is_no_added_sugar,  // MEH-1934
        // MEH-2662: sent explicitly so clearing the box / every chip clears
        // the stored value (null), rather than leaving the old one.
        ingredients: (editForm.ingredients || "").trim() || null,
        allergens: editForm.allergens?.length ? editForm.allergens : null,
        may_contain: editForm.may_contain?.length ? editForm.may_contain : null, // MEH-3439
        storage_info: (editForm.storage_info || "").trim() || null, // MEH-3444
        ...stampPayload(editForm), // MEH-4254
        ...costPayload(editForm), // MEH-3962
        ...detailPayload(editForm), // MEH-3442
        no_allergens: !!editForm.no_allergens, // MEH-3445
        available_weekdays: editForm.available_weekdays ?? null, // MEH-3618
        ...seasonPayload(editForm),
      };
      const r = await api.put(`/producers/me/products/${productId}`, seen.add(body));
      setProducts((p) => p.map((x) => (x.id === productId ? r.data : x)));
      setEditingId(null);
      showToast.success(t("toast_updated")); // MEH-1446
    } catch (err) {
      fail("edit", serverSentence(err) || tErr("save_failed")); // MEH-3261
    } finally {
      setSavingEdit(false);
    }
  };

  // MEH-4467: the row goes at once and «ביטול» in the toast brings it back;
  // the DELETE is sent when the toast closes (lib/use-undo-delete.js).
  const handleDelete = (id) => {
    const at = rows.findIndex((p) => p.id === id);
    const removed = rows[at];
    setConfirmDelete(null);
    if (!removed) return;
    setGoneIds((g) => [...g, id]);
    undoDelete.start({
      key: `product:${id}`,
      send: () => api.delete(`/producers/me/products/${id}`, { keepalive: true }).catch((err) => {
        if (err?.response?.status !== 404) throw err; // 404: deleted elsewhere, nothing to bring back
      }),
      restore: () => {
        setGoneIds((g) => g.filter((x) => x !== id));
        // A saved order (ProductOrganizer) writes a list without the hidden row.
        setProducts((p) => (p.some((x) => x.id === id) ? p : [...p.slice(0, at), removed, ...p.slice(at)]));
      },
      focusBack: () => sectionRef.current?.focus({ preventScroll: true }),
      failed: (toast) => showToast.error(tErr("delete_failed"), toast),
      message: t("toast_deleted"), // MEH-1446
      label: t("toast_deleted_undo"),
    });
  };

  // A confirmed delete removes the row, and its button, before close: focus
  // falls back to the products section rather than the top of the page (the
  // section, not its heading: embedded mode renders no heading).
  const sectionRef = useRef(null);

  // MEH-4590: a reload keeps the list, and the import with its result, on
  // screen until the new rows arrive. MEH-4467: the first read holds the
  // list's place; an open card with nothing in it pushed the page down.
  if (loading && !products) return <SkeletonList count={Math.min(Math.max(expectedCount, 1), SKELETON_MAX)} label={tCommon("loading")} testId="products-loading" />;

  return (
    <div
      ref={sectionRef}
      tabIndex={-1}
      className={`focus:outline-none ${embedded ? "" : "bg-surface border border-border rounded-lg p-6"}`}
    >
      {products && !loadError && (
        <>
          <ProductPhotosPanel
            products={products}
            today={today}
            asked={photosAsked}
            live={live}
            hidden={adding || editingId !== null}
            onSaved={(saved) => setProducts((p) => p.map((x) => (x.id === saved.id ? saved : x)))}
          />
          <ProductDietPanel products={products} today={today} hidden={adding || editingId !== null}
            onSaved={(saved) => setProducts((p) => p.map((x) => (x.id === saved.id ? saved : x)))} />
        </>
      )}
      <div className={embedded ? "flex items-center justify-end mb-4" : "flex items-center justify-between mb-4"}>
        {!embedded && (
          <Heading level={3} size={3}>{t("section_heading")}</Heading>
        )}
        {/* MEH-1097 F14: the top add button is redundant with the EmptyState CTA
            while empty — show it only once products exist (or restores after the
            first add). Empty state → the EmptyState CTA is the single button. */}
        {!adding && products?.length > 0 && (
          <ActionRow className="w-full sm:w-fit">
            {/* The one filled action here; the ways to import are outlined (Sapir 23/12/2026). */}
            <Button type="submit" size="sm" leadingIcon={<Plus size={14} />}
              onClick={() => { setAdding(true); setError(""); setFormErrors({}); }}
            >
              {t("add_cta")}
            </Button>
            {manyProducts && editingId === null && (
              // MEH-4821: the four ways to import wait behind one button (Sapir 26/12/2026).
              <Button type="button" variant="outlined" size="sm" data-testid="products-import-toggle"
                aria-expanded={importOpen} aria-controls="products-import"
                onClick={() => setImportOpen((o) => !o)}
              >
                {t("import_cta")}
                <CaretDown size={14} weight="bold" aria-hidden="true" className={`transition-transform ${importOpen ? "rotate-180" : ""}`} />
              </Button>
            )}
          </ActionRow>
        )}
      </div>

      <div id="products-import">
      {/* MEH-3430: «העלאת תפריט» — a strip at 0–2 products, a button at 3+.
          Steps aside while a product form is open; a review in progress stays. */}
      {products && !loadError && (
        <MenuImport
          // MEH-297: rows imported at signup open straight in review; the key
          // remounts it when they appear after the first render.
          // MEH-3457: only on the way in. Publishing clears the rows, and a
          // remount then would wipe the summary and the delivery offer.
          key={cameFromSignup ? "signup" : "own"}
          productCount={products.length}
          hidden={adding || editingId !== null}
          folded={manyProducts && !importOpen}
          initialRows={signupRows}
          initialSource={signupImport?.source ?? null}
          initialReadInfo={signupImport?.readInfo ?? null}
          onClosed={signupRows ? clearPendingImport : undefined}
          beforeWrite={undoDelete.flush}
          onPublished={() => setReloadKey((k) => k + 1)}
          onDelivery={onDelivery}
          onOpenDelivery={onOpenDelivery}
        />
      )}

      {/* MEH-4425: «ייבוא מגיליון» — a secondary import action on the product
          list (Shopify / Wix / Square place import there). Same step-aside rule. */}
      {products && !loadError && (
        <CatalogSync
          hidden={adding || editingId !== null}
          folded={manyProducts && !importOpen}
          beforeWrite={undoDelete.flush}
          onSynced={() => setReloadKey((k) => k + 1)}
        />
      )}
      </div>

      {/* MEH-1597: card-level "where it appears" line. The MEH-1539 standard
          allows one per card when it covers every field, which it does here —
          name, description and price all surface in the same public list. */}
      <p className="text-xs text-fg-muted mb-3">{t("where")}</p>

      {/* MEH-2094: the toggle's own guidance line (MEH-1539 principle 4 — a
          dashboard field states what it is AND where it appears). With zero
          products there is nothing to mark, so the affordance says what to do
          first instead of rendering a control that cannot act. */}
      {onTopProductChange && products !== null && !loadError && (
        <p className="text-xs text-fg-muted mb-3" data-testid="top-product-hint">
          {t(products.length === 0 ? "top_product_empty_hint" : "top_product_hint")}
        </p>
      )}

      {errorLine("list", "mb-3")}

      {/* MEH-1261 F1: load failure gets its own state — never the EmptyState
          (which invites adding a product to a catalog that may already exist). */}
      {/* MEH-4467: the shared «did not load» box (ui/ListLoadError), not a
          bordered box of its own inside the edit card's frame. */}
      {loadError && (
        <ListLoadError inline message={tErr("load_failed")} onRetry={() => setReloadKey((k) => k + 1)} testId="products-load-error" />
      )}

      {products?.length === 0 && !adding && (
        <>
        <EmptyState
          title={t("empty.title")}
          description={t("empty.description")}
          ctaLabel={t("empty.cta")}
          ctaOnClick={() => { setAdding(true); setError(""); setFormErrors({}); }}
          example={
            // MEH-1172: no floating decorative icon — the example card IS the
            // visual (Carbon empty-state pattern). Full opacity, slightly wider.
            <div className="w-full max-w-sm text-start">
              <p className="text-xs text-fg-muted mb-1">{t("empty.sample_label")}</p>
              <div className="border border-border rounded-md p-3 bg-surface-card flex items-center gap-3">
                <div className="w-14 h-14 rounded-sm bg-green-50 flex items-center justify-center shrink-0">
                  <Package size={24} className="text-fg-muted" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-text">{t("empty.sample_name")}</p>
                  <p className="text-xs text-fg-muted">{t("empty.sample_price")}</p>
                </div>
              </div>
            </div>
          }
        />
        {/* MEH-4467: a workshop counts like a first product (submission_gate
            `_has_offering`), and every «מוצר ראשון או סדנה» row lands here. */}
        {!hasWorkshops && (
          <p className="text-center -mt-6 mb-4">
            <Link href="/producer/dashboard/experiences/new" className="min-h-touch inline-flex items-center text-sm text-primary underline underline-offset-2 hover:text-primary-dark focus-ring rounded">
              {t("empty.workshop_link")}
            </Link>
          </p>
        )}
        </>
      )}

      <div className="space-y-3 mb-4">
        {products?.map((product) => (
          editingId === product.id ? (
            <form
              key={product.id}
              onSubmit={(e) => handleEdit(product.id, e)}
              noValidate
              className="border border-border rounded-md p-4 space-y-5 bg-green-50"
            >
              <RequiredNote />
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-text">{t("edit_heading")}</p>
                <Pressable type="button" onClick={cancelEdit} aria-label={t("cancel_aria")}>
                  <X size={16} className="text-fg-muted" aria-hidden="true" />
                </Pressable>
              </div>
              {product.price_min == null && product.price_range && (
                <p className="text-xs text-fg-muted mb-2">
                  {t("edit_legacy_price_note", { range: product.price_range })}
                </p>
              )}
              {/* MEH-4007: the photo first — it is what the owner has in hand. */}
              <div>
                {/* MEH-1096: group heading — file input below is labelled by its
                    own wrapping <label>, so this stays a <span>. */}
                <span className="text-xs text-fg-muted mb-1 block">{tForm("image_label")}</span>
                <UploadZone
                  imageUrl={editForm.image_url}
                  uploading={editUploading}
                  onUpload={handleEditImageUpload}
                  onRemove={() => setEditForm((f) => ({ ...f, image_url: "" }))}
                  tForm={tForm}
                />
                {errorLine("edit photo", "mt-2")}
              </div>
              {/* MEH-1273 group (a) — details: name + description (tight spacing within, wider between groups). */}
              <div className="space-y-3">
                <div>
                  <Input
                    id={`edit-product-${product.id}-name`}
                    label={tForm("name_label")}
                    required
                    value={editForm.name || ""}
                    onChange={(e) => {
                      setEditForm((f) => ({ ...f, name: e.target.value }));
                      clearFieldError(setEditFormErrors, "name");
                    }}
                    error={editFormErrors.name}
                  />
                </div>
                <div>
                  <Input
                    id={`edit-product-${product.id}-description`}
                    label={<>{tForm("description_label")} <OptionalMark /></>}
                    value={editForm.description || ""}
                    onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                  />
                  <ProductDescriptionSuggest idPrefix={`edit-product-${product.id}`} input={editForm} onUse={(d) => setEditForm((f) => ({ ...f, description: d }))} />
                  <OrganicHint texts={[editForm.name, editForm.description]} className="mt-1" />
                </div>
              </div>

              {/* MEH-1273 group (b) — price: ₪ inside the input (logical start-3); labels drop "(₪)". */}
              <div className="grid grid-cols-2 gap-2">
                <PriceField
                  id={`edit-product-${product.id}-price-min`}
                  label={tForm("price_min_label")}
                  value={editForm.price_min || ""}
                  placeholder={tForm("price_min_placeholder")}
                  onChange={(e) => {
                    setEditForm((f) => ({ ...f, price_min: e.target.value }));
                    clearFieldError(setEditFormErrors, "price_min");
                  }}
                  error={editFormErrors.price_min}
                />
                <PriceField
                  id={`edit-product-${product.id}-price-max`}
                  label={tForm("price_max_label")}
                  optionalSuffix={tForm("price_max_optional_suffix")}
                  value={editForm.price_max || ""}
                  placeholder={editForm.price_min ? tForm("price_max_placeholder") : ""} // MEH-4007: «למשל 60» read as a price
                  onChange={(e) => {
                    setEditForm((f) => ({ ...f, price_max: e.target.value }));
                    clearFieldError(setEditFormErrors, "price_max");
                  }}
                  error={editFormErrors.price_max}
                />
              </div>
              <PriceVatHint />
              {/* MEH-4007: unit, sizes, diet, allergens, storage, days — behind «פרטים נוספים». */}
              <ProductMoreFields idPrefix={`edit-product-${product.id}`} form={editForm} setForm={setFormOf(product.id)} tForm={tForm} tErr={tErr} variants={product.variants}
                sharePage={sharePageFor(product, sharePage)}
                saleProduct={product} onSaleSaved={(saved) => setProducts((p) => p.map((x) => (x.id === saved.id ? saved : x)))}>
                {/* MEH-3617: sizes or flavours, saved on their own button. */}
                <ProductVariantsField productId={product.id} variants={product.variants} withCost productPrice={ownPrice(product)}
                  onSaved={(_, saved) => setProducts((p) => p.map((x) => (x.id === product.id ? { ...x, ...saved } : x)))} />
                {takesOrders && (
                  <ProductOptionGroupsField productId={product.id} linked={product.option_groups}
                    onSaved={(g) => setProducts((p) => p.map((x) => (x.id === product.id ? { ...x, option_groups: g } : x)))} />
                )}
              </ProductMoreFields>
              {errorLine("edit")}
              <ActionRow>
                <Button
                  type="submit"
                  disabled={savingEdit || editUploading}
                  variant="primary" size="sm"
                >
                  {savingEdit ? t("save_edit_saving") : t("save_edit_cta")}
                </Button>
                <Button
                  type="button"
                  onClick={cancelEdit}
                  variant="outlined" size="sm"
                >
                  {t("cancel_edit_cta")}
                </Button>
              </ActionRow>
            </form>
          ) : (
            <div
              key={product.id}
              // The long form closes above the new row, so the page would stay far below it.
              ref={product.id === justAddedId ? revealOnMount : undefined}
              data-testid={isTopProduct(product) ? "product-row-top" : "product-row"}
              // MEH-2094: the marked row is distinguishable AT REST (ring +
              // tinted fill), not only on hover — a hover-only cue is invisible
              // on touch, which is the primary surface here.
              className={`relative flex flex-wrap items-center gap-3 p-3 rounded-md transition-colors ${
                isTopProduct(product)
                  ? "bg-primary/5 ring-2 ring-primary hover:bg-primary/10"
                  : "bg-green-50 hover:bg-green-100"
              }`}
            >
              {product.image_url && failedThumbs[product.id] !== product.image_url ? (
                <div className="relative w-12 h-12 shrink-0 rounded-sm overflow-hidden">
                  <Image
                    src={optimizeCloudinary(product.image_url, { aspectRatio: "1:1", width: 320 })}
                    alt={product.name}
                    fill
                    className="object-cover"
                    sizes="48px"
                    // MEH-1976: a 401 here previously rendered a broken glyph.
                    // Keyed by product id because this row is inside a .map —
                    // one flag would blank every sibling thumb.
                    onError={() =>
                      setFailedThumbs((prev) => ({ ...prev, [product.id]: product.image_url }))
                    }
                  />
                </div>
              ) : (
                <div className="w-12 h-12 shrink-0 rounded-sm bg-surface border border-border flex items-center justify-center">
                  <Package size={20} className="text-fg-muted/60" aria-hidden="true" />
                </div>
              )}
              <div className="flex-1 min-w-16">
                {/* MEH-4821: a tap anywhere on the row edits; the star and the ⋮ sit above it. */}
                <Pressable
                  onClick={() => startEdit(product)}
                  aria-label={t("card.edit_aria_template", { name: product.name })}
                  className="block max-w-full text-start font-medium text-sm text-text break-words own-direction focus:outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-primary"
                >
                  {product.name}
                </Pressable>
                {isTopProduct(product) && (
                  <p className="text-xs font-medium text-primary">{t("card.top_product_badge")}</p>
                )}
                {/* MEH-3926: the admin hid it; she sees why it is not on her page. */}
                {product.hidden_by_admin_at && (
                  <p className="text-xs font-medium text-error" data-testid="product-hidden-by-admin">
                    {t("card.hidden_by_admin")}
                  </p>
                )}
                {/* Its last day passed: off the page, kept here for next time. */}
                {seasonOver(product, today) && (
                  <p className="text-xs font-medium text-fg-muted" data-testid="product-season-over">
                    {t("card.season_over", { date: formatEventDate(product.available_until, locale, { day: "numeric", month: "long" }) })}
                  </p>
                )}
                {(() => {
                  if (hasNumericPrice(product))
                    return <p className="text-xs text-text"><ProductPrice product={product} /></p>;
                  if (product.price_range)
                    return <p className="text-xs text-text">{priceLabelText(product.price_range)}</p>;
                  // MEH-2924: no price at all = a seasonal price, said in words.
                  return <p className="text-xs text-fg-muted">{tPrice("varies")}</p>;
                })()}
              </div>
              {/* MEH-2094: the signature-product choice, in the row of the
                  product it names. aria-pressed carries the radio state to
                  assistive tech; the label names the ACTION, not the state.
                  Rendered only when the mount site supplied a handler — a star
                  that cannot persist anything is a dead control, the same thing
                  the zero-products branch above exists to avoid. */}
              {onTopProductChange && (
                <Pressable
                  type="button"
                  onClick={() => handleToggleTop(product)}
                  // MEH-2094: EVERY star is disabled while ANY toggle is in
                  // flight, not just this row's. There is one column, so two
                  // overlapping writes race: the second click would capture the
                  // OPTIMISTIC value as its `previous`, and a failure of the
                  // first would then revert on top of the second's committed
                  // write — UI showing null while the server holds a product.
                  disabled={topSavingId !== null}
                  aria-pressed={isTopProduct(product)}
                  aria-label={t(
                    isTopProduct(product)
                      ? "card.top_product_unmark_aria_template"
                      : "card.top_product_mark_aria_template",
                    { name: product.name },
                  )}
                  className={`tap-area p-1.5 rounded-full transition disabled:opacity-50 ${
                    isTopProduct(product)
                      ? "text-primary hover:bg-primary/10"
                      : "text-fg-muted hover:text-primary hover:bg-primary/5"
                  }`}
                >
                  <Star
                    size={16}
                    weight={isTopProduct(product) ? "fill" : "regular"}
                    aria-hidden="true"
                  />
                </Pressable>
              )}
              <AdminRowMenu
                touch
                ariaLabel={tQ("menu_aria", { item: product.name })}
                items={[
                  { key: "edit", label: tNav("edit"), onSelect: () => startEdit(product) },
                  { key: "delete", label: t("delete_confirm.confirm"), tone: "danger", onSelect: () => { setError(""); setConfirmDelete({ id: product.id, name: product.name }); } },
                ]}
              />
            </div>
          )
        ))}
      </div>

      {/* MEH-3055: order + groups, under the rows they act on. Hidden while a
          row is being edited or added, so two forms never compete. */}
      {products && !adding && editingId == null && (
        <ProductOrganizer products={products} onProductsChange={setProducts} beforeOrder={undoDelete.flush} />
      )}
      {products && takesOrders && !adding && editingId == null && <OptionGroupsPanel products={products} onProductsChange={setProducts} />}

      {adding && (
        <form onSubmit={handleAdd} noValidate className="border border-border rounded-md p-4 space-y-5 bg-green-50">
          <RequiredNote />
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-text">{t("add_heading")}</p>
            <Pressable type="button" onClick={() => { setAdding(false); setError(""); setFormErrors({}); }} aria-label={t("cancel_aria")}>
              <X size={16} className="text-fg-muted" aria-hidden="true" />
            </Pressable>
          </div>
          <AlertReachLine />
          {/* MEH-4007: the photo first — it is what the owner has in hand. */}
          <div>
            {/* MEH-1096: group heading — file input below is labelled by its
                own wrapping <label>, so this stays a <span>. */}
            <span className="text-xs text-fg-muted mb-1 block">{tForm("image_label")}</span>
            <UploadZone
              imageUrl={form.image_url}
              uploading={uploading}
              onUpload={handleImageUpload}
              onRemove={() => setForm((f) => ({ ...f, image_url: "" }))}
              tForm={tForm}
            />
            {errorLine("new photo", "mt-2")}
          </div>
          {/* MEH-1273 group (a) — details: name + description. */}
          <div className="space-y-3">
            <div>
              <Input
                id="new-product-name"
                label={tForm("name_label")}
                required
                value={form.name}
                onChange={(e) => {
                  setForm((f) => ({ ...f, name: e.target.value }));
                  clearFieldError(setFormErrors, "name");
                }}
                placeholder={tForm("name_placeholder")}
                error={formErrors.name}
              />
            </div>
            <div>
              <Input
                id="new-product-description"
                label={<>{tForm("description_label")} <OptionalMark /></>}
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder={tForm("description_placeholder")}
              />
              <ProductDescriptionSuggest idPrefix="new-product" input={form} onUse={(d) => setForm((f) => ({ ...f, description: d }))} />
              <OrganicHint texts={[form.name, form.description]} className="mt-1" />
            </div>
          </div>

          {/* MEH-1273 group (b) — price: ₪ inside the input (logical start-3); labels drop "(₪)". */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <PriceField
                id="new-product-price-min"
                label={tForm("price_min_label")}
                value={form.price_min}
                placeholder={tForm("price_min_placeholder")}
                onChange={(e) => {
                  setForm((f) => ({ ...f, price_min: e.target.value }));
                  clearFieldError(setFormErrors, "price_min");
                }}
                error={formErrors.price_min}
              />
              <PriceField
                id="new-product-price-max"
                label={tForm("price_max_label")}
                optionalSuffix={tForm("price_max_optional_suffix")}
                value={form.price_max}
                placeholder={form.price_min ? tForm("price_max_placeholder") : ""} // MEH-4007: «למשל 60» read as a price
                onChange={(e) => {
                  setForm((f) => ({ ...f, price_max: e.target.value }));
                  clearFieldError(setFormErrors, "price_max");
                }}
                error={formErrors.price_max}
              />
            </div>
            {/* MEH-1239: clarify the price pair — single price vs range (Wolt/Shopify). */}
            <p className="text-xs text-fg-muted">{tForm("price_hint")}</p>
            {/* MEH-2924: what an empty price does on the page. */}
            <p className="text-xs text-fg-muted">{tForm("price_optional_hint")}</p>
            <PriceVatHint />
          </div>

          {/* MEH-4007: unit, diet, allergens, storage, days — behind «פרטים נוספים». */}
          <ProductMoreFields idPrefix="new-product" form={form} setForm={setForm} tForm={tForm} tErr={tErr} />
          {errorLine("new")}
          <div className="flex gap-2">
            <Button
              type="submit"
              disabled={saving || uploading}
              variant="primary" size="sm" className="flex-1"
            >
              {saving ? t("add_submitting") : t("add_submit_cta")}
            </Button>
          </div>
        </form>
      )}

      {/* MEH-1447: confirm before DELETE (replaces one-click delete). A failure
          is told in a toast. */}
      {confirmDelete && (
        <Dialog onClose={() => setConfirmDelete(null)} labelledBy="product-delete-title" size="sm" className="space-y-3" fallbackFocus={() => sectionRef.current}>
          <p id="product-delete-title" className="font-medium text-base text-text">
            {t("delete_confirm.title", { name: confirmDelete.name })}
          </p>
          <p className="text-sm text-fg-muted">{t("delete_confirm.body")}</p>
          <ActionRow>
            <Button
              type="button"
              onClick={() => handleDelete(confirmDelete.id)}
              variant="danger" size="sm"
            >
              {t("delete_confirm.confirm")}
            </Button>
            <Button
              type="button"
              data-autofocus
              onClick={() => setConfirmDelete(null)}
              variant="outlined" size="sm"
            >
              {t("delete_confirm.cancel")}
            </Button>
          </ActionRow>
        </Dialog>
      )}

      {/* MEH-2137 chunk 3: SOFT duplicate-name confirm. Confirming adds the
          product as-is; declining (Escape and the phone's Back too) sends
          nothing and leaves the form filled so the name can be changed. */}
      {confirmDuplicate && (
        <Dialog onClose={() => setConfirmDuplicate(false)} labelledBy="product-duplicate-title" size="sm" className="space-y-3" fallbackFocus={() => sectionRef.current} dismissible={!saving}>
          <p id="product-duplicate-title" className="font-medium text-base text-text">
            {t("duplicate_name_confirm.title")}
          </p>
          <ActionRow>
            <Button
              type="button"
              data-testid="duplicate-confirm"
              busy={saving}
              onClick={() => {
                setConfirmDuplicate(false);
                submitAdd();
              }}
              variant="primary" size="sm"
            >
              {t("duplicate_name_confirm.confirm")}
            </Button>
            <Button
              type="button"
              data-testid="duplicate-cancel"
              data-autofocus
              disabled={saving}
              onClick={() => setConfirmDuplicate(false)}
              variant="outlined" size="sm"
            >
              {t("duplicate_name_confirm.cancel")}
            </Button>
          </ActionRow>
        </Dialog>
      )}
    </div>
  );
}

// MEH-1273: presentational helpers — local to ProductsSection (inline
// duplication, not a shared component). Save/upload logic stays in the parent;
// these own layout only.

// Price field with the ₪ adornment rendered INSIDE the input, via the
// canonical Input startAdornment (MEH-1809 — was a hand-rolled duplicate of
// this same primitive; now reuses it directly, error prop included).
// MEH-1597: `placeholder` added so the two price inputs can carry an example
// like every other field in the card. Plain number, no ₪ — the currency glyph
// is already rendered inside the input below, and products are numeric since
// MEH-295.
/** @param {{ id: string, label: import("react").ReactNode, optionalSuffix?: import("react").ReactNode, value: string | number, onChange: (e: import("react").ChangeEvent<HTMLInputElement>) => void, placeholder?: string, required?: boolean, error?: import("react").ReactNode }} props */
function PriceField({ id, label, optionalSuffix, value, onChange, placeholder, required = false, error }) {
  return (
    <Input
      id={id}
      label={
        optionalSuffix ? (
          <>
            {label}
            <span className="text-fg-muted"> {optionalSuffix}</span>
          </>
        ) : (
          label
        )
      }
      required={required}
      type="number"
      min={SHARED.product_price_min}
      max={SHARED.product_price_max}
      step={0.5}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      startAdornment={MARKET.currencySymbol}
      error={error}
    />
  );
}

// Click-to-upload zone with thumbnail preview + replace/remove affordance.
// REUSES: app/[locale]/producer/dashboard/events/new/page.js:251-288 (dashed
// click-to-upload label + thumbnail/remove). Upload handler stays in the parent.
function UploadZone({ imageUrl, uploading, onUpload, onRemove, tForm }) {
  // MEH-1976: must precede the `if (imageUrl)` return — hooks cannot be
  // conditional. Holds the src that failed to load, so a new imageUrl clears
  // it during render with no effect.
  const [failedSrc, setFailedSrc] = useState(null);
  if (imageUrl && failedSrc !== imageUrl) {
    return (
      <div className="flex items-center gap-3">
        <div className="relative w-16 h-16 rounded-sm overflow-hidden shrink-0 border border-border">
          <Image src={optimizeCloudinary(imageUrl, { aspectRatio: "1:1", width: 320 })} alt={tForm("image_alt")} fill className="object-cover" sizes="64px" onError={() => setFailedSrc(imageUrl)} />
        </div>
        {/* MEH-2033: sr-only (NOT hidden) keeps the input in the tab order —
            display:none removes it and the wrapping label is not natively
            focusable (WCAG 2.1.1). Ring on focus-within is the keyboard
            affordance; this label has no border, so the ring alone carries it. */}
        <label className="cursor-pointer text-sm text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current rounded focus-within:ring-2 focus-within:ring-primary">
          {uploading ? tForm("image_uploading") : tForm("image_replace")}
          <input
            type="file"
            accept="image/*"
            data-testid="product-image-input"
            className="sr-only"
            onChange={onUpload}
            disabled={uploading}
          />
        </label>
        <Pressable type="button" onClick={onRemove} className="min-h-touch md:min-h-0 text-sm text-error underline decoration-[1.5px] underline-offset-[5px] decoration-error/35 hover:decoration-current">
          {tForm("image_remove")}
        </Pressable>
      </div>
    );
  }
  // MEH-2033: sr-only + focus-within — same keyboard-reachability fix as
  // EventForm (MEH-2031) / ExperienceForm (MEH-2012), word for word.
  return (
    <label className="flex flex-col items-center justify-center gap-1 text-center text-sm text-fg-muted border border-dashed border-border rounded-sm px-4 py-6 cursor-pointer hover:bg-green-50 transition focus-within:border-primary focus-within:ring-2 focus-within:ring-primary">
      <Package size={20} className="text-fg-muted" aria-hidden="true" />
      <span>{uploading ? tForm("image_uploading") : tForm("image_upload_cta")}</span>
      <input
        type="file"
        accept="image/*"
        data-testid="product-image-input"
        className="sr-only"
        onChange={onUpload}
        disabled={uploading}
      />
    </label>
  );
}
