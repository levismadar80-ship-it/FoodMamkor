// @ts-check
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { formErrorMessage } from "@/lib/errors";
import { BAG_ICONS, iconOptions } from "@/lib/choice-icons";
import { submitReview } from "@/lib/rescue";
import SHARED from "@/lib/server-constants.json";
import FORM_LIMITS from "@/lib/server-form-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";
import { useKeptDraft } from "@/lib/use-kept-draft";
import AiNotice from "@/components/AiNotice";
import ReviewPhotoPicker from "@/components/ReviewPhotoPicker";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";
import Textarea from "@/components/ui/Textarea";
import ToggleChips from "@/components/ui/ToggleChips";

/**
 * Module:   RescueReview
 * Purpose:  The review after a bag was collected: a star row, contents
 *           chips with a line of her own words for the business and, when the rating becomes her review of the business,
 *           a few words and one photo. Only the stars are required.
 * Does NOT: decide where the rating goes. The server says it on the order
 *           (`review_goes_public`): false once she has a review of this
 *           business, and then the form asks for no text it would not show.
 * Related:  backend POST /rescue/orders/{id}/review (buyer, after handed, once)
 * History:  MEH-2648 (creation) · MEH-4467 (text and photo)
 */
const STARS = [1, 2, 3, 4, 5];
const CONTENT_TAGS = SHARED.rescue_content_tags;
const NOTE = "font-body-sm text-sm text-fg-muted";
// The same floor as the review form of the business page.
const MIN_WORDS = 10;
/** @type {{ rating: number, tags: string[], contentsText: string, comment: string, photos: string[] }} */
const EMPTY = { rating: 0, tags: [], contentsText: "", comment: "", photos: [] };

/** @param {{ orderId: string, goesPublic: boolean, onDone?: () => void }} props */
export default function RescueReview({ orderId, goesPublic, onDone }) {
  const t = useTranslations("rescue");
  const tReviews = useTranslations("reviews");
  const tError = useTranslations("error");
  const [draft, setDraft, forgetDraft] = useKeptDraft(`rescue-review:${orderId}`, EMPTY);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [error, setError] = useState("");
  const { rating, tags } = draft;

  /** @param {Partial<typeof EMPTY>} part */
  const change = (part) => setDraft((old) => ({ ...old, ...part }));

  /** @param {string} tag */
  function toggle(tag) {
    change({ tags: tags.includes(tag) ? tags.filter((x) => x !== tag) : [...tags, tag] });
  }

  async function submit() {
    if (!rating) return;
    const comment = goesPublic ? draft.comment.trim() : "";
    const [photo] = goesPublic ? draft.photos : [];
    if (comment && comment.length < MIN_WORDS) {
      setError(tReviews("error_body_too_short"));
      return;
    }
    const contentsText = (draft.contentsText ?? "").trim();
    setBusy(true);
    setError("");
    try {
      await submitReview(orderId, {
        rating,
        contents_tags: tags,
        ...(contentsText && { contents_text: contentsText }),
        public: Boolean(goesPublic), // what the note above told her
        owner_sees: true,
        ...(comment && { comment }),
        ...(photo && { photo_url: photo }),
      });
      forgetDraft();
      onDone?.();
    } catch (err) {
      setError(formErrorMessage(err, tError, t("review.failed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-testid="rescue-review" className="border border-border rounded-md px-4 py-4">
      <p className="font-headline-md text-base font-bold text-text">{t("review.title")}</p>

      <div className="flex gap-1 mt-2" role="radiogroup" aria-label={t("review.title")}>
        {STARS.map((n) => (
          <Pressable
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={t("review.star", { n })}
            onClick={() => change({ rating: n })}
            data-testid={`rescue-review-star-${n}`}
            className={`w-11 h-11 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              n <= rating ? "text-gold-deep" : "text-fg-muted"
            }`}
          >
            ★
          </Pressable>
        ))}
      </div>

      {!goesPublic && <p className={`${NOTE} mt-2`} data-testid="rescue-review-public-note">{t("review.private_note")}</p>}
      <p id="rescue-review-contents" className="font-body-sm text-sm text-fg-muted mt-3 mb-1">
        {t("review.contents")}
        <span className="block text-xs" data-testid="rescue-review-contents-note">{t("review.contents_note")}</span>
      </p>
      <ToggleChips
        tiles
        labelledBy="rescue-review-contents"
        testIdPrefix="rescue-review-tag"
        options={iconOptions(CONTENT_TAGS, BAG_ICONS, (tag) => t(`review.tag.${tag}`))}
        value={tags}
        onToggle={toggle}
      />
      <label htmlFor="rescue-review-contents-text" className="block font-body-sm text-sm text-fg-muted mt-3 mb-1">
        {t("review.contents_text")}
      </label>
      <Input
        inline
        size="sm"
        id="rescue-review-contents-text"
        value={draft.contentsText ?? ""}
        onChange={(e) => change({ contentsText: e.target.value })}
        {...serverTextLimit(FORM_LIMITS.field_max.RescueReviewCreate.contents_text)}
        className="w-full"
        data-testid="rescue-review-contents-text"
      />

      {/* Beside the words and photo it speaks of: the line above goes to the business only. */}
      {goesPublic && <p className={`${NOTE} mt-4`} data-testid="rescue-review-public-note">{t("review.public_note")}</p>}
      {goesPublic && <WordsAndPhoto draft={draft} setDraft={setDraft} onPhotoBusy={setPhotoBusy} />}

      {/* Above the submit, per the canvas brief: someone with a complaint
          should find the door before they rate and leave. */}
      <p className="font-body-sm text-sm text-fg-muted mt-4" data-testid="rescue-review-problem">
        {t.rich("review.problem", {
          contact: (chunks) => (
            <Link href="/contact?topic=order" className="tap-area font-semibold text-primary text-link focus-ring" data-testid="rescue-review-contact">
              {chunks}
            </Link>
          ),
        })}
      </p>

      {error && (
        <InlineMessage className="mt-2" data-testid="rescue-review-error">
          {error}
        </InlineMessage>
      )}

      <Button
        type="button"
        onClick={submit}
        busy={busy} disabled={!rating || photoBusy}
        data-testid="rescue-review-submit"
        variant="primary" size="lg" className="w-full mt-3"
      >
        {t("review.submit")}
      </Button>
    </div>
  );
}

/**
 * What goes on the business page beside the stars, both optional.
 * @param {{ draft: typeof EMPTY, setDraft: (change: (old: typeof EMPTY) => typeof EMPTY) => void, onPhotoBusy: (busy: boolean) => void }} props
 */
function WordsAndPhoto({ draft, setDraft, onPhotoBusy }) {
  const t = useTranslations("rescue");
  /** @param {string[] | ((prev: string[]) => string[])} next */
  const setPhotos = (next) =>
    setDraft((old) => ({ ...old, photos: typeof next === "function" ? next(old.photos) : next }));
  return (
    <div className="mt-4 space-y-3">
      <div>
        <label htmlFor="rescue-review-comment" className="block font-body-sm text-sm text-fg-muted mb-1">
          {t("review.comment")}
        </label>
        <Textarea
          inline
          size="sm"
          id="rescue-review-comment"
          value={draft.comment}
          onChange={(e) => {
            const comment = e.target.value;
            setDraft((old) => ({ ...old, comment }));
          }}
          rows={3}
          {...serverTextLimit(FORM_LIMITS.field_max.RescueReviewCreate.comment)}
          className="w-full resize-none"
          data-testid="rescue-review-comment"
        />
      </div>
      {/* Above the photo: a picked photo is checked at once. */}
      <AiNotice kind="review" testId="rescue-review-ai-notice" />
      <ReviewPhotoPicker value={draft.photos} onChange={setPhotos} onBusy={onPhotoBusy} max={1} hint={t("review.photo_hint")} />
    </div>
  );
}
