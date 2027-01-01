// @ts-check
"use client";
/**
 * Module:   PricingAiFill
 * Purpose:  «ספרו במילים או הדביקו את ההודעה» on the pricing calculator
 *           (MEH-4124 v2): the owner writes her costs in her own words, or
 *           pastes the message she was asked a price in, and the calculator
 *           fills with the numbers the text writes. What the text left out is
 *           listed as a question, and its step opens (the host does that).
 * Touches:  POST /pricing/ai-fill (public, per-IP limit; nothing is stored);
 *           POST /pricing/ai-fill-image for «או העלו צילום של ההודעה» (7/12):
 *           the photo comes back as text, goes in the box, and is read as above.
 *           After a fill the box asks «שאלה או תיקון?» (7/12, Sapir «מה יהיה הכי
 *           נוח»): a fix («המשלוח בעצם 100») fills that field, a question gets a
 *           short answer under the box that changes no number. Her numbers go
 *           with it (`now`) so the answer can use them.
 * Does NOT: decide values (lib/pricing-draft.js), read the text
 *           (backend/app/services/pricing_reader.py) or price anything.
 * Related:  components/FormFillBox.jsx (REUSES: the write → read → draft flow,
 *           the 20-character floor) · components/pricing/PricingStep.jsx
 *           (the same native <details> card).
 */
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Camera, NotePencil } from "@phosphor-icons/react";
import api from "@/lib/api";
import { humanCheck, robotRefusal, startHumanCheck } from "@/lib/human-check";
import { detailToMessage, refusalText } from "@/lib/errors";
import AiNotice from "@/components/AiNotice";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import InlineMessage from "@/components/ui/InlineMessage";
import LongWaitNote from "@/components/ui/LongWaitNote";
import { fieldKey } from "@/lib/pricing-draft";
import { shrinkMenuImage } from "@/lib/menu-image"; // REUSES: the menu photo's shrink (Vercel body cap)
import {
  FillPricingCalculatorPricingAiFillPostResponse as PricingFillOut,
  ReadPricingPhotoPricingAiFillImagePostResponse as PhotoOut,
} from "@/lib/generated/api.zod";
import SHARED from "@/lib/server-form-constants.json";
import { uiNames } from "@/components/ui/UiNames";

// The server's 3–6,000 (schemas/form_fill.py PricingFillIn): a question or a
// fix can be a few words. TEXT_MAX REUSES page_fill's ceiling.
const TEXT_MIN = SHARED.field_range.PricingFillIn.text.min;
const TEXT_MAX = SHARED.field_max.PricingFillIn.text;
// REUSES: FormFillBox.jsx PHOTO_ACCEPT — what the server's magic-byte check takes.
const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,application/pdf";

/** @typedef {(k: string, v?: Record<string, string | number>) => string} T */
/** @typedef {{ filled: number, missing: string[], answer?: string | null }} Outcome */

/**
 * The read: the draft, or a message to show. Rule 19: parsed before use.
 * @param {{ text: string, now: Record<string, number | null> }} body @param {T} t
 * @param {Element | null} host
 * @returns {Promise<{ draft?: Record<string, unknown>, error?: string }>}
 */
async function readText(body, t, host) {
  try {
    const res = await api.post("/pricing/ai-fill", body, ...(await humanCheck("pricing_fill", host)));
    const parsed = PricingFillOut.safeParse(res.data);
    if (!parsed.success) return { error: t("ai_fill.failed") };
    return { draft: /** @type {Record<string, unknown>} */ (parsed.data.draft) };
  } catch (err) {
    return { error: detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("ai_fill.failed") };
  }
}

/**
 * A photo of the message → its text, or "" when it could not be read, with
 * the server's words when it took the sender for a robot or for one try too many.
 * @param {File} file @param {Element | null} host
 * @returns {Promise<{ text: string, refused?: string | null }>}
 */
async function readMessagePhoto(file, host) {
  try {
    const fd = new FormData();
    const blob = await shrinkMenuImage(file);
    fd.append("file", blob, blob === file ? file.name : "post.jpg");
    const parsed = PhotoOut.safeParse((await api.post("/pricing/ai-fill-image", fd, ...(await humanCheck("pricing_fill", host)))).data);
    return { text: parsed.success ? parsed.data.text.slice(0, TEXT_MAX) : "" };
  } catch (err) {
    return { text: "", refused: refusalText(err) || robotRefusal(err) };
  }
}

/**
 * The draft's numbers that differ from the calculator now, and its VAT.
 * @param {Record<string, unknown>} draft @param {Record<string, number | null>} now
 */
function fixedFields(draft, now) {
  return Object.fromEntries(Object.entries(draft).filter(([k, v]) => k === "vat" || (typeof v === "number" && v !== now[k])));
}

/** What was filled and what is still a question. @param {{ outcome: Outcome, t: T, packed: boolean, byWeight: boolean }} props */
function FillOutcome({ outcome, t, packed, byWeight }) {
  return (
    <div data-testid="pricing-ai-outcome" className="space-y-1 text-sm">
      {outcome.answer && <p data-testid="pricing-ai-answer" className="max-w-none whitespace-pre-line rounded-md border border-border bg-surface p-2.5 text-text">{outcome.answer}</p>}
      {outcome.filled > 0 && <p className="text-text">{t("ai_fill.filled", { count: outcome.filled })}</p>}
      {outcome.missing.length > 0 && (
        <>
          <p className="font-semibold text-text">{t("ai_fill.missing")}</p>
          <ul className="list-disc ps-5 text-text" data-testid="pricing-ai-missing">
            {outcome.missing.map((f) => <li key={f}>{uiNames(t(`${fieldKey(f, packed, byWeight)}.label`))}</li>)}
          </ul>
          <p className="text-fg-muted">{t("ai_fill.missing_hint")}</p>
        </>
      )}
    </div>
  );
}

/**
 * @param {{ t: T, onDraft: (draft: Record<string, unknown>) => Outcome | null,
 *   now: Record<string, number | null>, packed?: boolean, byWeight?: boolean }} props
 *   onDraft: applies the draft; null when the text gave nothing to fill
 *   now: the calculator's numbers, sent so an answer can use them
 *   packed: a pack is sold, so a missing packaging or quantity is asked per pack
 *   byWeight: sold by the kilo, so a missing field is asked per kilo
 */
export default function PricingAiFill({ t, onDraft, now, packed = false, byWeight = false }) {
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [outcome, setOutcome] = useState(/** @type {Outcome | null} */ (null));

  const [photoReading, setPhotoReading] = useState(false);
  // After the first answer the box is for questions and fixes.
  const [followUp, setFollowUp] = useState(false);
  const tMissing = useTranslations("forms.missing");
  const mode = followUp ? "ask" : "fill";
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const host = () => fileRef.current?.parentElement ?? null;

  const read = async (source = text) => {
    if (source.trim().length < TEXT_MIN) {
      document.getElementById("pricing-ai-text")?.focus();
      return setError(tMissing("text", { min: TEXT_MIN }));
    }
    setError("");
    setOutcome(null);
    setReading(true);
    const { draft, error: failed } = await readText({ text: source, now }, t, host());
    setReading(false);
    if (!draft) return setError(failed ?? t("ai_fill.failed"));
    const answer = typeof draft.answer === "string" ? draft.answer : null;
    // A question changes no numbers. A fix changes only what differs from
    // the calculator now, so a number it repeats does not land elsewhere.
    const done = answer
      ? { filled: 0, missing: [] }
      : onDraft(followUp ? fixedFields(draft, now) : draft);
    // Nothing found and nothing asked: say so and keep the text to add to.
    if (!done) return setError(t("ai_fill.empty"));
    setOutcome({ ...done, answer });
    setText(""); // the box is now for the next question or fix
    setFollowUp(true);
  };

  // The photo's text goes in the box, where she can see and fix it, and is
  // read at once when it is long enough; otherwise she is asked to type it.
  const onPhoto = async (/** @type {File | undefined} */ file) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    setError("");
    setPhotoReading(true);
    const { text: found, refused } = await readMessagePhoto(file, host());
    setPhotoReading(false);
    if (found) setText(found);
    if (found.trim().length < TEXT_MIN) return setError(refused || t("ai_fill.photo_failed"));
    await read(found);
  };

  return (
    <details data-testid="pricing-ai-fill" className="group mt-4 rounded-lg border border-border bg-background-alt">
      <summary className="flex min-h-touch cursor-pointer list-none items-start gap-2 rounded-lg px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
        <NotePencil size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
        <span className="min-w-0">
          <span className="block font-semibold text-text underline-offset-4 group-hover:underline">{t("ai_fill.title")}</span>
          <span className="block max-w-read text-sm text-fg-muted">{t("ai_fill.intro")}</span>
        </span>
      </summary>
      <div className="space-y-3 px-3 pb-3">
        <Textarea
          id="pricing-ai-text"
          label={t(`ai_fill.${mode}_label`)}
          placeholder={t(`ai_fill.${mode}_placeholder`)}
          rows={followUp ? 2 : 5}
          maxLength={TEXT_MAX}
          value={text}
          onFocus={() => startHumanCheck("pricing_fill")}
          onChange={(/** @type {any} */ e) => { setText(e.target.value); setError(""); startHumanCheck("pricing_fill"); }}
          disabled={photoReading}
          data-testid="pricing-ai-text"
        />
        {/* Above the photo button: a picked photo is sent at once. */}
        <AiNotice kind="pricing_fill" testId="pricing-ai-notice" />
        <input ref={fileRef} type="file" accept={PHOTO_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true"
          data-testid="pricing-ai-photo-input" onChange={(e) => onPhoto(e.target.files?.[0])} />
        {error && <InlineMessage tone="error" size="sm">{error}</InlineMessage>}
        <ActionRow>
          <Button type="button" variant="secondary" size="sm" loading={photoReading} loadingText={t("ai_fill.photo_reading")} disabled={photoReading || reading}
            leadingIcon={<Camera size={16} aria-hidden="true" />} onClick={() => fileRef.current?.click()} data-testid="pricing-ai-photo">
            {t("ai_fill.photo")}
          </Button>
          <Button size="sm" onClick={() => read()} loading={reading} loadingText={t("ai_fill.reading")} disabled={photoReading} data-testid="pricing-ai-read">
            {t(`ai_fill.${mode}_send`)}
          </Button>
        </ActionRow>
        {photoReading && <LongWaitNote />}
        {/* always mounted, so a screen reader announces what arrives in it */}
        <div role="status">{outcome && <FillOutcome outcome={outcome} t={t} packed={packed} byWeight={byWeight} />}</div>
      </div>
    </details>
  );
}
