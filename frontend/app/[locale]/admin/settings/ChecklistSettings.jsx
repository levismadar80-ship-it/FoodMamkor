// @ts-check
"use client";

/**
 * ChecklistSettings — MEH-1399 chunk 2. Edit the pre-approval review checklist
 * without a deploy: reword an item, change its hint, reorder, retire, add.
 *
 * Lives in its own file rather than inside settings/page.js because that file
 * is already 356 lines with a blanket `max-lines-per-function` disable; adding
 * a fifth stateful section to it would make the disable load-bearing rather
 * than historical. The page takes a two-line touch.
 *
 * Does NOT delete. Retirement is `active: false`, and the constraint is below
 * this component: `producer_review_checks.item_id` is ON DELETE RESTRICT, so a
 * delete button could only ever produce a 500 on the items that have history.
 * The UI says «הפסקת שימוש» rather than offering a bin, so the affordance
 * matches what the database will actually allow.
 *
 * MEH-2177: the save button mirrors the SERVER's label rule (≥3 letters), and
 * an item that fails it says so on its own row. The previous guard was weaker
 * than the server's, so a short label passed the button and returned a generic
 * failure naming no item — see the LABEL_MIN_LETTERS note below.
 *
 * Saves the WHOLE list in one PUT — order in the array is the order on screen,
 * and the server assigns `position` from the index. That is why reordering here
 * is local state plus one save, not a per-row API call.
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Plus } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { withSeen } from "@/lib/use-seen";
import InlineMessage from "@/components/ui/InlineMessage";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Textarea from "@/components/ui/Textarea";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Pressable from "@/components/ui/Pressable";
import { SkeletonBlock } from "@/components/Skeleton";
import SHARED from "@/lib/server-form-constants.json";

const ICON = 16;

// MEH-4724: the rows the card shows while its list is still out: the seven
// items the list started with (the d4a9c31e6f82 migration). It was one line, so
// a list that came after the page's SECTIONS_WAIT_MS pushed every card below it.
const LOADING_ROWS = 7;

// MEH-2177: mirrors the server rule EXACTLY — it is not a second opinion about
// what a good label looks like. `AdminChecklistItemIn._strip_label`
// (backend/app/schemas/schemas.py:2669-2683) delegates to
// `_min_letters_validator` (:121-131), which strips the value and then requires
// at least `min_count` (default 3) characters surviving
// `_LETTER_REGEX = re.compile(r"[^א-תa-zA-Z]")` (:21) — i.e. ≥3 Hebrew or Latin
// letters. Digits, punctuation and emoji do not count.
//
// The button used to gate on `label.trim().length > 0`, which is a WEAKER rule,
// so a two-letter label passed the button and came back as the generic
// «השמירה נכשלה» that names no item. The 422 is correct; the client was simply
// disagreeing with it and doing so silently.
//
// MEH-555 is why the floor exists at all: this string is copied into
// `producer_review_checks.label_snapshot` at tick time, so a punctuation-only
// label becomes a permanent audit record of an attestation to nothing.
const LABEL_MIN_LETTERS = 3;
const LABEL_LETTER_RE = /[א-תa-zA-Z]/g;

/** The fields wrap so a long item is read whole; an item is still one line.
 * @param {string} v */
const withoutLineBreaks = (v) => v.replace(/\s+/g, (gap) => (gap.includes("\n") ? " " : gap));

const labelLetterCount = (label) =>
  ((label || "").trim().match(LABEL_LETTER_RE) || []).length;

const labelIsValid = (label) => labelLetterCount(label) >= LABEL_MIN_LETTERS;

// A row the admin has added but not yet saved has no server id. `null` is the
// signal the API uses to mean "create this one", so the client never invents a
// temporary id that could collide with a real one.
const blankItem = () => ({ id: null, label: "", hint: "", active: true });

const toItems = (rows) =>
  rows.map((item) => ({
    id: item.id,
    label: item.label,
    hint: item.hint ?? "",
    active: item.active,
  }));

/**
 * MEH-3818: the settings page reads this list together with its own settings
 * and shows the page once, so this card no longer opens as a one-line
 * «טוענת…» and then grows by ~1,600px under the admin.
 * `preload` undefined → the card loads the list itself (standalone use);
 * null → the page is still reading it; `{ data }` / `{ error: true }` → the
 * page's answer.
 * @param {{ preload?: { data?: any[], error?: boolean } | null }} props
 */
export default function ChecklistSettings({ preload } = {}) {
  const t = useTranslations("admin.settings.checklist");
  const tProducts = useTranslations("settings.products.organize");
  const [items, setItems] = useState(null);
  const [opened, setOpened] = useState(/** @type {any[] | null} */ (null)); // MEH-3625: as the server sent it
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const load = useCallback(() => {
    api
      // include_inactive: editing a list you cannot fully see is not editing —
      // a retired item has to stay reachable to be brought back.
      .get("/admin/checklist-items?include_inactive=true")
      .then((res) => {
        setItems(toItems(res.data));
        setOpened(res.data);
      })
      .catch(() => setLoadError(true));
  }, []);

  const selfLoad = preload === undefined;
  useEffect(() => {
    if (selfLoad) load();
  }, [load, selfLoad]);

  // The page's answer, adopted once, during render (no effect, no extra
  // paint): the card's first paint already shows the list.
  const [adopted, setAdopted] = useState(false);
  if (preload && !adopted) {
    setAdopted(true);
    // A body that is not a list is a failed read, as it was for the
    // card's own load (toItems throws on it, and .catch showed the error).
    if (preload.error || !Array.isArray(preload.data)) setLoadError(true);
    else if (items === null) {
      setItems(toItems(preload.data));
      setOpened(preload.data);
    }
  }

  // Every mutation clears the confirmation. "נשמר" is a claim about the list
  // on screen, not about a save that happened at some point in the past — so
  // the first keystroke after a save has to withdraw it, or the admin reads a
  // tick next to unsaved work. Same defect class as a checked DoD box: an
  // artifact asserting a state it is no longer describing.
  const dirty = () => setSaved(false);

  const update = (index, patch) => {
    dirty();
    setItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    );
  };

  const move = (index, delta) => {
    dirty();
    setItems((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  // Rows read as text until she asks to edit one. A new row, or one whose
  // label would not save, is always open.
  const [editing, setEditing] = useState(() => new Set());
  const fields = useRef(/** @type {Record<string, HTMLTextAreaElement | null>} */ ({}));
  const newField = useRef(/** @type {HTMLTextAreaElement | null} */ (null));

  const addItem = () => {
    dirty();
    // The new row opens below the button that was pressed: put the cursor in it.
    flushSync(() => setItems((prev) => [...prev, blankItem()]));
    newField.current?.focus();
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const { data } = await api.put("/admin/checklist-items", withSeen({
        items: items.map((item) => ({
          id: item.id,
          label: item.label,
          // "" is how an empty input reads; the API normalises it to NULL.
          hint: item.hint || null,
          active: item.active,
        })),
      }, opened && { items: opened }));
      setItems(toItems(data));
      setOpened(data);
      setSaved(true);
    } catch (err) {
      // Surfaced rather than swallowed: a 404 here means another admin retired
      // an item this tab still had open, and silently reloading would discard
      // whatever the admin just typed.
      setSaveError(
        err?.response?.status === 404
          ? t("save_error_gone")
          : detailToMessage(err?.response?.data?.detail) || t("save_error"),
      );
    } finally {
      setSaving(false);
    }
  };

  if (loadError) {
    return (
      <Card>
        <Heading level={2} size={4} className="mb-2">{t("title")}</Heading>
        <InlineMessage className="mb-3">{t("load_error")}</InlineMessage>
        <Pressable
          type="button"
          onClick={() => {
            setLoadError(false);
            load();
          }}
          tapArea
          className="text-sm text-primary underline"
        >
          {t("retry")}
        </Pressable>
      </Card>
    );
  }

  if (!items) {
    return (
      <Card aria-busy="true">
        <Heading level={2} size={4}>{t("title")}</Heading>
        <p className="text-xs text-muted mt-1 mb-4">{t("intro")}</p>
        <p className="sr-only">{t("loading")}</p>
        {/* The key keeps React from turning this box into the button row below
            the list, which the browser reports as a layout shift. Row heights
            are the closed rows' (114 px on a phone, 90 px from md). */}
        <div key="loading" className="space-y-3" data-testid="checklist-settings-loading">
          {Array.from({ length: LOADING_ROWS }, (_, i) => (
            <SkeletonBlock key={i} watch={i === 0} className="block h-[114px] md:h-[90px] rounded-lg" />
          ))}
          <SkeletonBlock className="!mt-4 block h-11 rounded-md" />
        </div>
      </Card>
    );
  }

  const canSave = items.every((item) => labelIsValid(item.label));

  return (
    <Card>
      <Heading level={2} size={4}>{t("title")}</Heading>
      <p className="text-xs text-muted mt-1 mb-4">{t("intro")}</p>

      <ul className="divide-y divide-border">
        {items.map((item, index) => (
          <li
            key={item.id ?? `new-${index}`}
            className="py-3"
          >
            {item.id && !editing.has(item.id) && labelIsValid(item.label) ? (
              <div className="break-words">
                {/* Grey, not faded: 60% of the grey under it fell below a readable contrast. */}
                <p className={`text-sm font-medium ${item.active ? "" : "text-muted"}`}>{item.label}</p>
                {item.hint && <p className="text-xs text-muted mt-1">{item.hint}</p>}
              </div>
            ) : (
              <div className="space-y-2">
                <Textarea
                  rows={2}
                  ref={(el) => {
                    if (item.id) fields.current[item.id] = el;
                    else if (el && index === items.length - 1) newField.current = el;
                  }}
                  label={t("item_label")}
                  value={item.label}
                  onChange={(e) => update(index, { label: withoutLineBreaks(e.target.value) })}
                  {...serverTextLimit(SHARED.field_max.AdminChecklistItemIn.label)}
                  // Inline, on the row that is wrong, rather than one message
                  // under the button: the admin edits a list of up to a dozen
                  // items and «לכל סעיף חייב להיות טקסט» told her nothing about
                  // WHICH one. Textarea wires `error` through aria-invalid +
                  // aria-describedby, so this is announced, not merely red.
                  error={labelIsValid(item.label) ? undefined : t("label_too_short")}
                />
                <Textarea
                  rows={2}
                  label={t("hint_label")}
                  value={item.hint}
                  onChange={(e) => update(index, { hint: withoutLineBreaks(e.target.value) })}
                  {...serverTextLimit(SHARED.field_max.AdminChecklistItemIn.hint)}
                />
              </div>
            )}

            {/* One line of controls under every row, so a row with no
                explanation leaves no gap. MEH-3832: raw buttons, not
                IconButton, whose .tap-area zones would overlap side by side. */}
            <div className="mt-1 flex flex-wrap items-center justify-end gap-1">
              {item.id && !editing.has(item.id) && labelIsValid(item.label) ? (
                <>
                  <span className="me-auto text-xs text-muted">{t(item.active ? "active" : "inactive")}</span>
                  <Pressable
                    type="button"
                    onClick={() => {
                      // «עריכה» replaces itself with the field: put the cursor in it.
                      flushSync(() => setEditing((prev) => new Set(prev).add(item.id)));
                      fields.current[item.id]?.focus();
                    }}
                    aria-label={t("edit_item", { label: item.label })}
                    className="min-h-touch min-w-touch md:min-h-8 text-sm text-primary underline"
                  >
                    {t("edit")}
                  </Pressable>
                </>
              ) : (
                <Checkbox
                  className="me-auto flex items-center gap-2 text-xs"
                  checked={item.active}
                  onChange={(e) => update(index, { active: e.target.checked })}
                >
                  <span>{t(item.active ? "active" : "inactive")}</span>
                </Checkbox>
              )}
              {/* A saved row that is open closes here; «שמירת הרשימה» still saves. */}
              {item.id && editing.has(item.id) && (
                <Pressable
                  type="button"
                  disabled={!labelIsValid(item.label)}
                  onClick={() =>
                    setEditing((prev) => {
                      const next = new Set(prev);
                      next.delete(item.id);
                      return next;
                    })
                  }
                  className="min-h-touch min-w-touch md:min-h-8 text-sm text-primary underline disabled:opacity-50"
                >
                  {tProducts("done_cta")}
                </Pressable>
              )}
              <Pressable
                type="button"
                onClick={() => move(index, -1)}
                disabled={index === 0}
                aria-label={t("move_up", { label: item.label || t("new_item") })}
                className="min-h-touch min-w-touch md:min-h-8 md:min-w-8 flex items-center justify-center text-muted hover:text-primary disabled:opacity-50"
              >
                <ArrowUp size={ICON} weight="bold" aria-hidden="true" />
              </Pressable>
              <Pressable
                type="button"
                onClick={() => move(index, 1)}
                disabled={index === items.length - 1}
                aria-label={t("move_down", { label: item.label || t("new_item") })}
                className="min-h-touch min-w-touch md:min-h-8 md:min-w-8 flex items-center justify-center text-muted hover:text-primary disabled:opacity-50"
              >
                <ArrowDown size={ICON} weight="bold" aria-hidden="true" />
              </Pressable>
            </div>
          </li>
        ))}
      </ul>

      {/* Above the button: under it the answer fell below the screen of a phone. */}
      {saveError && <InlineMessage size="xs" className="mt-4">{saveError}</InlineMessage>}
      {saved && !saveError && (
        <InlineMessage tone="success" size="xs" className="mt-4">{t("saved")}</InlineMessage>
      )}

      <ActionRow className="mt-4">
        <Button type="button" onClick={save} disabled={saving || !canSave} variant="primary" size="sm">
          {saving ? t("saving") : t("save")}
        </Button>
        <Button type="button" onClick={addItem} variant="outlined" size="sm">
          <Plus size={ICON} weight="bold" aria-hidden="true" />
          {t("add")}
        </Button>
      </ActionRow>
    </Card>
  );
}
