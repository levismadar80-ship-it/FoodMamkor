// @ts-check
"use client";

import Dialog from "@/components/ui/Dialog";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useSeen } from "@/lib/use-seen";
import { useUserApi } from "@/lib/use-api";
import { showToast } from "@/lib/toast";
import { detailToMessage } from "@/lib/errors";
import { SkeletonList } from "@/components/Skeleton";
// MEH-1176 F4: this was the last audited admin page NOT riding the MEH-228
// double-submit hook — create/update/delete/page-save all lacked an
// in-flight lock (and create/update/page-save swallowed errors silently).
import { useAdminAction } from "@/lib/use-admin-action";
import AdminLoadError from "@/components/admin/AdminLoadError";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import PageTitle from "@/components/ui/PageTitle";
import Textarea from "@/components/ui/Textarea";
import Pressable from "@/components/ui/Pressable";

export default function AdminContentPage() {
  const t = useTranslations("admin");
  const [section, setSection] = useState("categories");

  return (
    <div className="space-y-5">
      <PageTitle kind="tool">{t("content.title")}</PageTitle>

      <div className="flex gap-2 flex-wrap">
        {[
          { id: "categories", label: t("content.tabs.categories") },
          { id: "about", label: t("content.tabs.about") },
          { id: "terms", label: t("content.tabs.terms") },
        ].map((s) => (
          <Pressable type="submit"
            key={s.id}
            onClick={() => setSection(s.id)}
            className={`min-h-touch md:min-h-0 px-3 py-1.5 rounded-md text-sm transition ${
              section === s.id ? "bg-primary text-white" : "bg-surface border border-border hover:bg-accent"
            }`}
          >
            {s.label}
          </Pressable>
        ))}
      </div>

      {section === "categories" && <CategoriesEditor />}
      {(section === "about" || section === "terms") && <PageEditor key={section} slug={section} />}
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
    <div className="bg-surface border border-border rounded-md p-5 space-y-4">
      <form onSubmit={create} className="space-y-2">
        {/* Phone: the English address sits under the name in its own column,
            so its placeholder is never cut (390 px, MEH-3911 screenshots).
            DOM order = visual order, no CSS reorder (VisualOrderGuard). */}
        <div className="flex flex-col sm:flex-row sm:items-start gap-2">
          <div className="flex flex-col sm:flex-row gap-2 flex-1 min-w-0">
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
          <Button
            type="submit"
            busy={isBusy("category-create")}
            variant="primary" size="sm"
            className="self-start"
          >
            {t("content.categories.add")}
          </Button>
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
      </form>

      {loadError && <AdminLoadError onRetry={load} testId="admin-categories-load-error" />}
      {items === null && !loadError && <SkeletonList count={4} label={t("common.loading")} />}
      <ul className="space-y-2">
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
                {deleting ? t("content.categories.deleting") : t("content.categories.delete")}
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
    </div>
  );
}

function CategoryRow({ cat, onSave, onDelete, saving }) {
  const t = useTranslations("admin");
  const [name, setName] = useState(cat.name);
  const dirty = name !== cat.name;
  // No `aria-readonly` on the input below: native `readOnly` already reaches
  // assistive tech, and ARIA's first rule is not to duplicate native semantics.
  //
  // MEH-1456 chunk 2b: `categories.is_system` marks the rows seed_data owns.
  // The backend refuses their rename and delete (admin_extra.update_category /
  // delete_category); this is the reader half — the admin sees WHY before she
  // types, instead of after a 422. Strict `=== true`: a payload without the
  // field (an older backend) must fall through to the editable shape, never
  // lock every row.
  const locked = cat.is_system === true;

  return (
    // MEH-2426: flex-wrap + a floor on the input — at 375 the input's
    // intrinsic width pushed the count and the save/delete buttons past the
    // card's edge; now they drop to a second line instead.
    <li className="flex flex-wrap gap-2 items-center border border-border rounded-md p-2">
      {/* eslint-disable-next-line design-system/no-readonly-or-disabled-inputs -- a system category: read-only stays focusable and its title says why it is locked */}
      <Input
        inline
        size="md"
        value={name}
        onChange={(e) => setName(e.target.value)}
        readOnly={locked}
        // Design sweep 21/12: each row's name field had no accessible name.
        aria-label={t("content.categories.name_placeholder")}
        title={locked ? t("content.categories.system_hint") : undefined}
        data-testid={`category-name-${cat.id}`}
        className={`flex-1 min-w-[min(10rem,100%)] ${locked ? "!bg-background !text-fg-muted cursor-not-allowed" : ""}`.trim()}
      />
      {cat.requires_license === true && (
        <span
          data-testid={`category-license-badge-${cat.id}`}
          className="text-xs text-muted whitespace-nowrap border border-border rounded-lg px-2 py-1"
        >
          {t("content.categories.license_badge")}
        </span>
      )}
      {/* MEH-1034: per-row producer count (the editor is a list, not a table). */}
      <span className="text-xs text-muted whitespace-nowrap">
        {t("content.categories.producer_count", { count: cat.producer_count ?? 0 })}
      </span>
      {locked ? (
        // Replaces both action buttons rather than disabling them: a greyed
        // save + a greyed delete say "broken", a label says "not yours". The
        // `title` carries the where-it-belongs half for a reader who wants it
        // (a title is a desktop affordance; the badge text alone carries the
        // "not yours" half on a phone).
        <span
          data-testid={`category-system-badge-${cat.id}`}
          title={t("content.categories.system_hint")}
          className="text-xs text-muted whitespace-nowrap border border-border rounded-lg px-2 py-1"
        >
          {t("content.categories.system_badge")}
        </span>
      ) : (
        <>
          <Button variant="outlined" size="sm"
            onClick={() => onSave(cat.id, name)}
            busy={saving} disabled={!dirty}
            data-testid={`category-save-${cat.id}`}
          >
            {t("content.categories.save")}
          </Button>
          <Pressable type="submit"
            onClick={() => onDelete(cat)}
            data-testid={`category-delete-${cat.id}`}
            className="min-h-touch min-w-touch md:min-h-8 md:min-w-8 text-xs text-danger-600"
          >
            {t("content.categories.delete")}
          </Pressable>
        </>
      )}
    </li>
  );
}

// MEH-4467: the page is one cached read; the form below is keyed by the slug
// and by whether the read has answered, so it starts from the loaded text
// (an edit typed before the answer is replaced by it, as before) and a new
// slug starts clean, with no effect copying the answer into state. Save
// waits for the answer, so a save never remounts the form under its own
// «saved» line. A read still in flight when the save lands is discarded by
// SWR (a mutation wins over a request that started before it). The parent
// keys the editor by section: a save that lands after the tab changed must
// write its own page, not the one now open.
function PageEditor({ slug }) {
  const read = useUserApi(`/admin/pages/${slug}`, { dedupingInterval: 0 });
  const answered = read.data !== undefined;
  // Save sends the title and the body, so a blank editor after a failed read
  // would erase the page's text.
  if (read.error && !answered && !read.isValidating) {
    return <AdminLoadError onRetry={() => read.mutate()} testId="admin-page-load-error" />;
  }
  return (
    <PageEditorForm
      key={`${slug}:${answered ? "answered" : "waiting"}`}
      slug={slug}
      initial={read.data}
      ready={answered}
      onSaved={(next) => read.mutate(next, { revalidate: false })}
    />
  );
}

function PageEditorForm({ slug, initial, ready, onSaved }) {
  const t = useTranslations("admin");
  const { run, isBusy } = useAdminAction();
  const seen = useSeen(initial); // MEH-3625
  const [page, setPage] = useState({ title: initial?.title ?? "", body: initial?.body ?? "" });
  const [saved, setSaved] = useState(false);
  // MEH-1176 F4: hook-keyed busy state — the old try/finally had no catch,
  // so a failed save was silent; run() now surfaces the central error toast.
  const saving = isBusy(`page-save-${slug}`);

  const save = () =>
    run(`page-save-${slug}`, async () => {
      const payload = { title: page.title, body: page.body };
      seen.saved(payload, await api.put(`/admin/pages/${slug}`, seen.add(payload)));
      onSaved({ ...initial, title: page.title, body: page.body });
      setSaved(true);
    });

  return (
    <div className="bg-surface border border-border rounded-md p-5 space-y-3">
      <Input inline size="md"
        value={page.title}
        onChange={(e) => { setPage({ ...page, title: e.target.value }); setSaved(false); }}
        placeholder={t("content.page_editor.title_placeholder")}
        aria-label={t("content.page_editor.title_placeholder")}
        className="w-full font-semibold"
      />
      <Textarea inline size="sm"
        value={page.body}
        onChange={(e) => { setPage({ ...page, body: e.target.value }); setSaved(false); }}
        placeholder={t("content.page_editor.body_placeholder")}
        aria-label={t("content.page_editor.body_placeholder")}
        rows={16}
        className="w-full font-mono"
      />
      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={saving || !ready} variant="primary" size="sm">
          {saving ? t("content.page_editor.saving") : t("content.page_editor.save")}
        </Button>
        {saved && <InlineMessage as="span" tone="success">{t("content.page_editor.saved")}</InlineMessage>}
      </div>
    </div>
  );
}
