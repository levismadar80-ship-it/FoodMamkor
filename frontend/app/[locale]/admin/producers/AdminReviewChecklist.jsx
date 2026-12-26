// @ts-check
"use client";

/**
 * AdminReviewChecklist — the pre-approval review checklist for a pending
 * producer, rendered as a sub-row in AdminProducersTable.
 *
 * MEH-1396 (Phase 1) shipped this against a frozen constant with session-local
 * ticks. MEH-1399 (Phase 2) swapped the source for the API and made the ticks
 * persist; this file stays presentational — all state is in
 * use-review-checklist.js.
 *
 * Still a SOFT aid: ticks never gate the approve request. The hard gates
 * (photo 422 / licence 422) are server-side and untouched.
 *
 * The 5-state rule (CLAUDE.md) applies to the item list as a matrix, not two
 * lists — (0 items / 1 / many) × (closed / open). The closed states are the
 * counter in the header; the open ones are below. `items === null` (loading) is
 * deliberately distinct from `items === []` (an admin deactivated everything):
 * collapsing them would show "no items" during every load.
 */

import { useTranslations } from "next-intl";
import { CaretDown, CaretRight, ClipboardText } from "@phosphor-icons/react";
import ReviewEvidence from "./ReviewEvidence";
import GooglePlaceLink from "./GooglePlaceLink";
import AdminLoadError from "@/components/admin/AdminLoadError";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";
import { SkeletonRows } from "@/components/Skeleton";

const CARET_SIZE = 16;
const HEADER_ICON_SIZE = 18;
const EMPTY_SET = new Set();

export default function AdminReviewChecklist({
  open,
  onToggleOpen,
  checkedIds,
  onToggleItem,
  items,
  itemsError,
  onReloadItems,
  checksRead,
  onReloadChecks,
  saving,
  producer,
  onGooglePlaceLinked,
}) {
  const t = useTranslations("admin.producers.review.checklist");
  const checked = checkedIds || EMPTY_SET;
  const list = items || [];
  const doneCount = list.filter((item) => checked.has(item.id)).length;
  const Caret = open ? CaretDown : CaretRight;
  const loading = items === null;
  // A producer's recorded ticks are fetched when its row is EXPANDED, so before
  // that `checkedIds` is undefined — which is not the same as "nothing ticked".
  // Rendering the difference matters because the counter is the closed state's
  // only signal: a confident `0/7` on a business somebody already reviewed is
  // exactly the shape this repo keeps getting caught by — an answer that is an
  // artifact of what the query could not see. `?` says "open it and I will
  // tell you", which is true.
  const ticksKnown = checkedIds !== undefined;

  return (
    <div className="pt-1">
      <Pressable
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        className="inline-flex min-h-touch md:min-h-8 items-center gap-2 text-xs font-medium text-primary hover:underline"
      >
        <Caret size={CARET_SIZE} weight="bold" aria-hidden="true" />
        <ClipboardText size={HEADER_ICON_SIZE} aria-hidden="true" />
        <span>{t("title")}</span>
        {/* The counter is the CLOSED state's only signal, so it has to be
            honest while loading rather than reading a confident 0/0. */}
        <span className="text-muted tabular-nums">
          {loading
            ? "(…)"
            : ticksKnown
              ? `(${doneCount}/${list.length})`
              : `(${list.length})`}
        </span>
        {saving && <span className="text-xs text-muted">{t("saving")}</span>}
      </Pressable>

      {open && (
        <>
          {loading && <SkeletonRows rowClassName="py-1" className="mt-2" label={t("loading")} />}

          {itemsError && (
            <InlineMessage size="xs" className="mt-2">
              {t("load_error")}{" "}
              <Pressable
                type="button"
                onClick={onReloadItems}
                className="underline"
              >
                {t("retry")}
              </Pressable>
            </InlineMessage>
          )}

          {/* Distinct from the loading state above: this is a real, loaded,
              empty list — every item was deactivated in settings. Saying so
              beats rendering nothing, which reads as a broken component. */}
          {!loading && !itemsError && list.length === 0 && (
            <p className="mt-2 text-xs text-muted">
              {t("empty")}
            </p>
          )}

          {checksRead === "failed" && <AdminLoadError onRetry={onReloadChecks} testId="review-checks-error" />}

          {list.length > 0 && (
            <ul className="mt-2 space-y-2 max-w-xl">
              {list.map((item) => {
                const isChecked = checked.has(item.id);
                return (
                  <li key={item.id}>
                    {/* label wraps the input → no id needed, a11y intact */}
                    <Checkbox
                      className="flex items-start gap-2 text-xs"
                      boxClassName="mt-0.5"
                      checked={isChecked}
                      disabled={checksRead !== "ok"}
                      onChange={() => onToggleItem(item.id)}
                    >
                      <span className="flex flex-col">
                        <span
                          className={
                            isChecked ? "text-muted line-through" : "text-text"
                          }
                        >
                          {item.label}
                        </span>
                        {item.hint && (
                          <span className="text-xs text-muted">
                            {item.hint}
                          </span>
                        )}
                      </span>
                    </Checkbox>
                  </li>
                );
              })}
            </ul>
          )}

          {/* MEH-2582: map the Google profile while reviewing — the public
              Google-rating line needs a place_id, and the edit form alone
              left every business unmapped. */}
          {producer?.id && (
            <GooglePlaceLink
              producerId={producer.id}
              placeId={producer.google_place_id}
              onLinked={onGooglePlaceLinked}
            />
          )}

          <ReviewEvidence producer={producer} />
        </>
      )}
    </div>
  );
}
