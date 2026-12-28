// @ts-check
"use client";

/**
 * Module:   TextOffers
 * Purpose:  The rows under the save button of «תיאור העסק», after a save: a
 *           fact of the text that has a field of its own, a value to add in one
 *           tap, and a sentence that can leave the text because its field now
 *           holds it (MEH-2572, Sapir 27/12/2026).
 * Touches:  through `state` and `onText`, only on a click; PUT
 *           /producers/me/dismissed-hints for «לא רלוונטי לעסק שלנו».
 * Does NOT: decide what to offer (lib/text-offers.js, hooks/useTextOffers.js).
 * States:   nothing to offer → nothing drawn; at most SHOWN rows, the next one
 *           comes up when one is answered.
 * Placement: option A of the 27/12 study: after the save, where the thumb
 *           already is, pushing no field down.
 * Related:  components/producer/OwnerAttentionCard.jsx (the row's look) ·
 *           components/PageFillReview.jsx (RowValue).
 * History:  MEH-2572 (creation)
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import DismissHintMenu from "@/components/DismissHintMenu";
import DismissHintNotice from "@/components/DismissHintNotice";
import { RowValue } from "@/components/PageFillReview";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Pressable from "@/components/ui/Pressable";
import useDismissedHints from "@/hooks/useDismissedHints";
import { detailToMessage } from "@/lib/errors";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";
import { OFFER_TARGET, withoutSentence } from "@/lib/text-offers";

const SHOWN = 3;
const ACTION =
  "min-h-touch min-w-touch inline-flex items-center text-sm text-primary font-medium underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current shrink-0 focus-ring rounded disabled:opacity-50";

/** @typedef {import("@/hooks/useTextOffers").Offer} Offer */

/**
 * @param {{ offer: Offer, busy: boolean, onAct: () => void, onOpenCard?: (key: string) => void, onHide: () => void }} props
 */
function OfferRow({ offer, busy, onAct, onOpenCard, onHide }) {
  const t = useTranslations("dashboard.producer.text_offers");
  const tField = useTranslations("page_fill.fields");
  const { code, kind } = offer;
  const isField = kind === "value" || !OFFER_TARGET[code];
  const label = isField ? tField(code) : t(`rows.${code}.label`);
  const target = OFFER_TARGET[code];
  const cta = kind === "fact" ? t(`rows.${code}.cta`) : t(kind === "move" ? "move_cta" : "value_cta");
  const aria = `${cta}: ${label}`;
  return (
    <li className="flex items-start gap-x-2 py-2" data-testid={`text-offer-${kind}-${code}`}>
      <div className="flex-1 min-w-0 pt-2 text-sm">
        <p className="font-medium">{label}</p>
        {kind === "value" && <RowValue row={offer.row} />}
        {kind === "fact" && <p className="text-fg-muted">{t(`rows.${code}.text`)}</p>}
        {kind === "move" && <p className="text-fg-muted break-words">{t.rich("move_text", { sentence: () => <bdi>{keepNumbersWhole(offer.sentence)}</bdi> })}</p>}
        {kind === "fact" && target.href ? (
          <Link href={target.href} aria-label={aria} className={ACTION}>{cta}</Link>
        ) : (
          <Pressable
            aria-label={aria}
            busy={busy}
            onClick={() => (kind === "fact" ? onOpenCard?.(/** @type {string} */ (target.card)) : onAct())}
            className={ACTION}
          >
            {cta}
          </Pressable>
        )}
      </div>
      {code !== "kashrut" && (
        <DismissHintMenu item={label} onDismiss={onHide} testId={`text-offer-hide-${code}`} label={kind === "move" ? t("move_keep") : undefined} />
      )}
    </li>
  );
}

/**
 * @param {{
 *   profile: any,
 *   state: ReturnType<typeof import("@/hooks/useTextOffers").default>,
 *   text: string,
 *   onText: (next: string) => Promise<boolean>,
 *   onOpenCard?: (key: string) => void,
 *   blocked?: boolean,
 * }} props
 *   text: the description as saved. blocked: a card on the page holds unsaved
 *   edits, and an accept reseeds the cards, so it waits (as PageFillReview does).
 */
export default function TextOffers({ profile, state, text, onText, onOpenCard, blocked = false }) {
  const t = useTranslations("dashboard.producer.text_offers");
  const tHidden = useTranslations("dashboard.producer.questions");
  const tFill = useTranslations("page_fill");
  const hints = useDismissedHints(profile);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // What «ביטול» brings back: the text before a sentence left it, or a hidden row.
  const [undo, setUndo] = useState(/** @type {{ text: string, before?: string, after?: string, offer?: Offer } | null} */ (null));
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));

  // Every accept remounts this block, so once per mount is enough.
  const { takeFocus } = state;
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    if (takeFocus()) box.current?.focus();
  }, [takeFocus]);

  const offers = state.offers.filter((o) => o.kind !== "fact" || !hints.isDismissed(`about:${o.code}`));

  /** @param {Offer} offer */
  const act = async (offer) => {
    if (blocked) return setError(tFill("blocked"));
    setBusy(true);
    setError("");
    setUndo(null);
    try {
      if (offer.kind === "value") await state.accept(offer.row);
      if (offer.kind === "move") {
        const after = withoutSentence(text, offer.sentence);
        if (await onText(after)) setUndo({ text: t("moved"), before: text, after, offer });
      }
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tFill("save_failed"));
    }
    setBusy(false);
    box.current?.focus();
  };

  /** @param {Offer} offer */
  const hide = async (offer) => {
    setError("");
    if (offer.kind !== "fact") {
      state.keep(offer);
      setUndo({ text: t("kept"), offer });
    } else if (await hints.hide(`about:${offer.code}`)) {
      setUndo({ text: tHidden("row_hidden") });
    } else {
      setError(tFill("save_failed"));
    }
    box.current?.focus();
  };

  const bringBack = async () => {
    if (!undo) return;
    const { before, offer } = undo;
    // Text typed since would be lost under the older one.
    if (before !== undefined && blocked) return setError(tFill("blocked"));
    let ok = true;
    if (before !== undefined) ok = await onText(before);
    else if (offer) state.unkeep(offer);
    else ok = await hints.undo();
    if (!ok) return;
    // She wants the sentence there: don't ask again at once.
    if (before !== undefined && offer) state.keep(offer);
    setError("");
    setUndo(null);
    box.current?.focus();
  };

  // A text saved since is newer than the one «ביטול» holds.
  const canUndo = undo && (undo.after === undefined || undo.after === text);

  return (
    <div role="group" aria-label={t("title")} ref={box} tabIndex={-1} className="outline-none">
      {/* Always mounted, and says only that offers are here: the rows hold
          buttons, which a live region would read out again on every change. */}
      <p role="status" className="sr-only">{offers.length > 0 ? t("title") : ""}</p>
      {offers.length > 0 && (
        <div className="bg-primary/5 border border-primary/15 rounded-md px-3 pt-3 pb-1" data-testid="text-offers">
          <Heading level={3} size={5}>{t("title")}</Heading>
          <ul className="divide-y divide-border">
            {offers.slice(0, SHOWN).map((offer) => (
              <OfferRow
                key={`${offer.kind}:${offer.code}`}
                offer={offer}
                busy={busy}
                onAct={() => act(offer)}
                onOpenCard={onOpenCard}
                onHide={() => hide(offer)}
              />
            ))}
          </ul>
        </div>
      )}
      {error && <InlineMessage tone="error" size="sm" className="mt-2">{error}</InlineMessage>}
      {canUndo && <DismissHintNotice text={undo.text} onUndo={bringBack} testId="text-offers-undo" />}
    </div>
  );
}
