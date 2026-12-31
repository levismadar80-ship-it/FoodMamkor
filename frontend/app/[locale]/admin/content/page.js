// @ts-check
"use client";

import Dialog from "@/components/ui/Dialog";
import Card from "@/components/ui/Card";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { detailToMessage } from "@/lib/errors";
import { SkeletonList } from "@/components/Skeleton";
// MEH-1176 F4: this was the last audited admin page NOT riding the MEH-228
// double-submit hook — create/update/delete all lacked an in-flight lock
// (and create/update swallowed errors silently).
import { useAdminAction } from "@/lib/use-admin-action";
import AdminLoadError from "@/components/admin/AdminLoadError";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import PageTitle from "@/components/ui/PageTitle";
import Pressable from "@/components/ui/Pressable";

// MEH-4467: the «vision page» and «terms» tabs are gone. They edited the
// static_pages table, which no public page reads: /about and /terms come from
// messages/*.json, so a saved edit never reached the site.
export default function AdminContentPage() {
  const t = useTranslations("admin");

  return (
    <div className="space-y-5">
      <PageTitle kind="tool">{t("content.title")}</PageTitle>

      <CategoriesEditor />
    </div>
  );
}

// MEH-3911: same shape as the backend CategoryCreate.slug pattern.
// 2–50 characters, as CategoryCreate.slug (schemas/site.py) demands. Checked
// per hyphen-separated part: no nested-quantifier regex (security/detect-unsafe-regex).
const SLUG_PART = /^[a-z0-9]+$/;
const isEnglishSlug = (s) =>
  s.length >= 2 && s.length <= 50 && s.split("-").every((part) => SLUG_PART.test(part));

function CategoriesEditor() {
  const t = useTranslations("admin");
  const { run, isBusy } = useAdminAction();
  const [items, setItems] = useState(/** @type {any[] | null} null = no answer yet */ (null));
  const [loadError, setLoadError] = useState(false);
  const [name, setName] = useState("");
  // MEH-3911: the public slug (/producers/<slug>/<region>), typed in English.
  const [slug, setSlug] = useState("");
  const [nameMissing, setNameMissing] = useState(false);
  const [slugInvalid, setSlugInvalid] = useState(false);
  // MEH-3255 (D10): «דורשת רישיון?» has no default — null until she picks.
  const [requiresLicense, setRequiresLicense] = useState(null);
  const [licenseMissing, setLicenseMissing] = useState(false);
  // MEH-1023 Chunk B: replaces the native browser confirm with a modal dialog showing
  // the category name. { id, name } while a delete is pending; null otherwise.
  const [confirmDelete, setConfirmDelete] = useState(null);
  // MEH-1176 F4: the ad-hoc `deleting` state became the hook's per-key busy
  // flag — same UI contract (disabled buttons, Escape gate, dialog stays
  // open on failure), plus a genuine synchronous double-fire lock.
  const deleting = confirmDelete ? isBusy(`category-delete-${confirmDelete.id}`) : false;

  const load = () =>
    api
      .get("/admin/categories")
      .then((r) => {
        setItems(r.data);
        setLoadError(false);
      })
      .catch(() => setLoadError(true));
  // MEH-4467: declared before use (react-hooks/immutability); mount-only read.
  useEffect(() => { load(); }, []);

  const create = (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameMissing(true);
      return;
    }
    if (!isEnglishSlug(slug)) {
      setSlugInvalid(true);
      return;
    }
    if (requiresLicense === null) {
      setLicenseMissing(true);
      return;
    }
    run("category-create", async () => {
      await api.post("/admin/categories", { name, slug, requires_license: requiresLicense });
      showToast.success(t("content.categories.added_toast"));
      setName("");
      setSlug("");
      setRequiresLicense(null);
      load();
    });
  };
  const update = (id, newName) =>
    run(
      `category-save-${id}`,
      async () => {
        await api.put(`/admin/categories/${id}`, { name: newName });
        showToast.success(t("content.categories.renamed_toast"));
        load();
      },
      // MEH-1589: the MEH-1571 update_category guards return 422 with an
      // approved Hebrew detail string (license-rename block / name taken);
      // without this callback a blocked save looked like a dead button.
      // A detail with no text (network/500, a code-only object) falls back
      // to the generic save error — never a blank screen (MEH-1943: the
      // {code, message} object shape is shown like the string).
      (err) => {
        const detail = err?.response?.data?.detail;
        showToast.error(detailToMessage(detail) || t("content.categories.save_error"));
      },
    );
  // Open the confirm dialog; the DELETE call only fires from confirmRemove.
  // MEH-1034: carry producer_count so the dialog can show the blast radius.
  const remove = (cat) =>
    setConfirmDelete({ id: cat.id, name: cat.name, producer_count: cat.producer_count ?? 0 });
  const confirmRemove = () =>
    run(
      `category-delete-${confirmDelete.id}`,
      async () => {
        await api.delete(`/admin/categories/${confirmDelete.id}`);
        showToast.success(t("content.categories.deleted_toast"));
        load();
        setConfirmDelete(null); // close only on success
      },
      // Keep the dialog open on failure so the admin can retry or cancel.
      () => showToast.error(t("content.categories.delete_error")),
    );

  return (
    <Card padding="lg" className="space-y-4">
      <form onSubmit={create} className="space-y-2">
        {/* Phone: the English address sits under the name in its own column,
            so its placeholder is never cut (390 px, MEH-3911 screenshots).
            DOM order = visual order, no CSS reorder (VisualOrderGuard). */}
        <div className="flex flex-col sm:flex-row gap-2">
          <Input inline size="md"
            aria-label={t("content.categories.name_placeholder")}
            placeholder={t("content.categories.name_placeholder")}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setNameMissing(false);
            }}
            className="flex-1 min-w-0"
          />
          <Input inline size="md"
            dir="ltr"
            aria-label={t("content.categories.slug_label")}
            placeholder={t("content.categories.slug_placeholder")}
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value.trim().toLowerCase());
              setSlugInvalid(false);
            }}
            className="flex-1 min-w-0"
          />
        </div>
        {nameMissing && (
          <InlineMessage size="xs">{t("content.categories.name_missing")}</InlineMessage>
        )}
        {slugInvalid && (
          <InlineMessage size="xs">{t("content.categories.slug_invalid")}</InlineMessage>
        )}
        {/* MEH-3255 (D10): the licence answer is required on create. */}
        <fieldset className="text-sm" data-testid="category-license-choice">
          <legend className="mb-1">{t("content.categories.license_question")}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {[true, false].map((value) => (
              <Checkbox
                key={String(value)}
                radio
                name="requires_license"
                checked={requiresLicense === value}
                onChange={() => {
                  setRequiresLicense(value);
                  setLicenseMissing(false);
                }}
              >
                {t(value ? "content.categories.license_yes" : "content.categories.license_no")}
              </Checkbox>
            ))}
          </div>
          {licenseMissing && (
            <InlineMessage size="xs" className="mt-1">
              {t("content.categories.license_choose")}
            </InlineMessage>
          )}
        </fieldset>
        {/* Last: the licence question above belongs to the same form (MEH-4467). */}
        <Button
          type="submit"
          busy={isBusy("category-create")}
          variant="primary" size="sm"
          className="w-full sm:w-auto sm:self-start"
        >
          {t("content.categories.add")}
        </Button>
      </form>

      {loadError && <AdminLoadError onRetry={load} testId="admin-categories-load-error" />}
      {items === null && !loadError && <SkeletonList count={4} label={t("common.loading")} />}
      {items?.some((c) => c.is_system === true) && (
        <p className="text-sm text-muted" data-testid="category-system-hint">
          {t("content.categories.system_hint")}
        </p>
      )}
      <ul className="divide-y divide-border">
        {items === null ? null : items.length === 0 ? !loadError && (
          <li className="text-sm text-muted text-center py-4">{t("content.categories.empty")}</li>
        ) : (
          items.map((c) => (
            <CategoryRow
              key={c.id}
              cat={c}
              onSave={update}
              onDelete={remove}
              saving={isBusy(`category-save-${c.id}`)}
            />
          ))
        )}
      </ul>

      {/* Confirmation modal — mirrors users/page.js confirm dialog pattern (MEH-1023 Chunk B) */}
      {confirmDelete && (
        <Dialog
          labelledBy="category-delete-title"
          size="sm"
          dismissible={!deleting}
          onClose={() => setConfirmDelete(null)}
          className="space-y-4"
        >
            <p id="category-delete-title" className="font-medium text-base">
              {t("content.categories.confirm_delete", {
                name: confirmDelete.name,
                count: confirmDelete.producer_count,
              })}
            </p>
            <ActionRow>
              <Button
                disabled={deleting}
                onClick={confirmRemove}
                variant="danger" size="sm"
              >
                {deleting ? t("content.categories.deleting") : t("users.actions.delete")}
              </Button>
              <Button type="submit" data-autofocus
                disabled={deleting}
                onClick={() => setConfirmDelete(null)}
                variant="outlined" size="sm"
              >
                {t("common.cancel")}
              </Button>
            </ActionRow>
        </Dialog>
      )}
    </Card>
  );
}

function CategoryRow({ cat, onSave, onDelete, saving }) {
  const t = useTranslations("admin");
  const [name, setName] = useState(cat.name);
  const dirty = name !== cat.name;
  const [editing, setEditing] = useState(false);
  const field = useRef(/** @type {HTMLInputElement | null} */ (null));
  const editButton = useRef(/** @type {HTMLButtonElement | null} */ (null));
  // Closing the field (cancel, or a save that landed) takes the focused button
  // away: the focus goes back to «עריכה», not to the top of the page. Someone
  // who already moved on keeps their place.
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing && document.activeElement === document.body) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  // The new name came back from the server: the row reads as text again.
  const [savedName, setSavedName] = useState(cat.name);
  if (savedName !== cat.name) {
    setSavedName(cat.name);
    setEditing(false);
  }
  // MEH-1456 chunk 2b: `categories.is_system` marks the rows seed_data owns.
  // The backend refuses their rename and delete (admin_extra.update_category /
  // delete_category); this is the reader half — the admin sees WHY before she
  // types, instead of after a 422. Strict `=== true`: a payload without the
  // field (an older backend) must fall through to the editable shape, never
  // lock every row.
  const locked = cat.is_system === true;

  if (editing) {
    return (
      <li className="py-3 space-y-3">
        <Input
          ref={field}
          inline
          size="md"
          value={name}
          onChange={(e) => setName(e.target.value)}
          // Design sweep 21/12: each row's name field had no accessible name.
          aria-label={t("content.categories.name_placeholder")}
          data-testid={`category-name-${cat.id}`}
          className="w-full"
        />
        {/* The delete stays away from the two daily actions. */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <ActionRow>
            <Button
              variant="primary"
              size="sm"
              onClick={() => onSave(cat.id, name)}
              busy={saving}
              disabled={!dirty}
              data-testid={`category-save-${cat.id}`}
            >
              {t("content.categories.save")}
            </Button>
            <Button
              variant="outlined"
              size="sm"
              onClick={() => {
                setName(cat.name);
                setEditing(false);
              }}
            >
              {t("common.cancel")}
            </Button>
          </ActionRow>
          <Pressable
            type="button"
            onClick={() => onDelete(cat)}
            data-testid={`category-delete-${cat.id}`}
            className="mt-2 min-h-touch px-3 text-sm text-danger-600 sm:mt-0"
          >
            {t("users.actions.delete")}
          </Pressable>
        </div>
      </li>
    );
  }

  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="font-medium text-text break-words" data-testid={`category-name-${cat.id}`}>
          {cat.name}
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted">
          {/* MEH-1034: per-row producer count (the editor is a list, not a table). */}
          <span>{t("content.categories.producer_count", { count: cat.producer_count ?? 0 })}</span>
          {cat.requires_license === true && (
            <span data-testid={`category-license-badge-${cat.id}`}>
              {t("content.categories.license_badge")}
            </span>
          )}
          {/* A label, not a greyed button: what it means is said once, above the list. */}
          {locked && (
            <span data-testid={`category-system-badge-${cat.id}`}>{t("content.categories.system_badge")}</span>
          )}
        </p>
      </div>
      {!locked && (
        <Pressable
          ref={editButton}
          type="button"
          onClick={() => {
            // «עריכה» gives its place to the field: put the cursor in it.
            flushSync(() => setEditing(true));
            field.current?.focus();
          }}
          aria-label={t("settings.checklist.edit_item", { label: cat.name })}
          data-testid={`category-edit-${cat.id}`}
          className="shrink-0 min-h-touch min-w-touch text-sm text-primary underline"
        >
          {t("common.edit")}
        </Pressable>
      )}
    </li>
  );
}
