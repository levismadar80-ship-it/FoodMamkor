// @ts-check
"use client";

/**
 * Module:   FormFillBox
 * Purpose:  «יש לכם מתכון כתוב?» (MEH-3740): the owner pastes text she
 *           already has and the form fills itself as a draft. The host form
 *           stays the place she checks and saves; nothing is saved here.
 *           One box for every dashboard form on the shared engine: the host
 *           passes `form` (the field map name) and its own title and intro.
 * Touches:  POST /producers/me/ai-fill/{form}, or the admin's twin
 *           POST /admin/producers/{id}/ai-fill/{form} when the host passes
 *           `producerId` (no save either way). With `photo`, also
 *           POST /producers/me/ai-fill-image (or the admin's
 *           /admin/producers/{id}/ai-fill-image): a photo of the post comes
 *           back as its text, which is put in the box and read as above.
 * Does NOT: decide which draft fields land where (the host's onDraft does),
 *           or save (the host form's own route, with its validation and
 *           moderation). The business page has its own flow, PageFillPanel.
 * Related:  components/PageFillPanel.jsx (REUSES: the write → read flow, the
 *           20-character floor, the page_fill reading/cancel/failure copy) ·
 *           backend/app/routers/form_fill.py
 * History:  MEH-3740 (creation, form=recipe) · MEH-3751 follow-up, 04/12
 *           (`producerId`: an admin building a business's event or
 *           experience reads its post through the admin route) · 04/12
 *           (`photo`: «או העלו צילום של המודעה», on the boxes about a post) ·
 *           MEH-4467, 23/12 (`shortIntro`: one short line while closed, the
 *           full intro moves inside; the event and experience forms)
 */

import { useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Camera, CaretDown, NotePencil } from "@phosphor-icons/react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import AiNotice from "@/components/AiNotice";
import ActionRow from "@/components/ui/ActionRow";
import Box from "@/components/ui/Box";
import Button from "@/components/ui/Button";
import Textarea from "@/components/ui/Textarea";
import InlineMessage from "@/components/ui/InlineMessage";
import LongWaitNote from "@/components/ui/LongWaitNote";
import { shrinkMenuImage } from "@/lib/menu-image"; // REUSES: the menu photo's shrink (Vercel body cap)
import {
  FillMyFormProducersMeAiFillFormPostResponse as FormFillOut,
  ReadMyPostImageProducersMeAiFillImagePostResponse as FormFillImageOut,
} from "@/lib/generated/api.zod";
import Pressable from "@/components/ui/Pressable";
import SHARED from "@/lib/server-constants.json";
import FORM_SHARED from "@/lib/server-form-constants.json";

const TEXT_MIN = SHARED.page_text_min;
const TEXT_MAX = FORM_SHARED.field_max.PageFillIn.text;
// REUSES: MenuImport.jsx ACCEPT — what the server's magic-byte check takes.
const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,application/pdf";

/** @param {Record<string, unknown>} draft @returns {boolean} the text gave at least one field */
function draftHasContent(draft) {
  return Object.values(draft).some((v) => (Array.isArray(v) ? v.length > 0 : v !== null && v !== ""));
}

/**
 * A photo (or PDF) of the post → its text. Throws when it could not be read.
 * @param {File} file @param {string | null} producerId @returns {Promise<string>}
 */
async function readPhoto(file, producerId) {
  const fd = new FormData();
  const blob = await shrinkMenuImage(file);
  fd.append("file", blob, blob === file ? file.name : "post.jpg");
  // Two literal calls, so the route guards see both callers.
  const res = producerId
    ? await api.post(`/admin/producers/${producerId}/ai-fill-image`, fd)
    : await api.post("/producers/me/ai-fill-image", fd);
  const parsed = FormFillImageOut.safeParse(res.data);
  if (!parsed.success) throw new Error("shape");
  return parsed.data.text;
}

/**
 * @param {{ form: string, title: string, intro: string, shortIntro?: string,
 *   onDraft: (draft: Record<string, unknown>) => void,
 *   producerId?: string | null, photo?: boolean, headingAs?: "h2" | "h3" }} props
 *   producerId: an admin writing for this business (the admin route)
 *   shortIntro: what the closed box says instead of `intro`
 *   headingAs: h2 right under the page's title (every form); h3 inside a card
 *   photo: offer «או העלו צילום של המודעה» (the boxes about a post)
 */
export default function FormFillBox({ form, title, intro, shortIntro = undefined, onDraft, producerId = null, photo = false, headingAs: Title = "h2" }) {
  const t = useTranslations("page_fill");
  const tMissing = useTranslations("forms.missing");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [photoReading, setPhotoReading] = useState(false);
  const fileRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const panelId = useId();
  const textId = `${panelId}-text`;

  const read = async (source = text) => {
    if (source.trim().length < TEXT_MIN) {
      setError(tMissing("text", { min: TEXT_MIN }));
      document.getElementById(textId)?.focus();
      return;
    }
    setError("");
    setReading(true);
    try {
      // Two literal calls, so the route guards see both callers.
      const res = producerId
        ? await api.post(`/admin/producers/${producerId}/ai-fill/${form}`, { text: source })
        : await api.post(`/producers/me/ai-fill/${form}`, { text: source });
      // Rule 19: parse before use.
      const parsed = FormFillOut.safeParse(res.data);
      if (!parsed.success) throw new Error("shape");
      // Nothing found: say so and keep the text, so she can add to it
      // (the approved page-fill line, REUSES PageFillPanel's «empty»).
      if (!draftHasContent(parsed.data.draft)) {
        setError(t("empty"));
        return;
      }
      onDraft(parsed.data.draft);
      setText("");
      setOpen(false);
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || t("failed"));
    } finally {
      setReading(false);
    }
  };

  // The photo's text goes in the box, where she can see and fix it, and is
  // read at once when it is long enough; otherwise she is asked to paste.
  const onPhoto = async (/** @type {File | undefined} */ file) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    setError("");
    setPhotoReading(true);
    let found = "";
    try {
      found = (await readPhoto(file, producerId)).slice(0, TEXT_MAX);
    } catch (err) {
      // A file the server refused (type, size) or a used-up day says why;
      // anything else is «could not read the photo».
      const res = /** @type {any} */ (err)?.response;
      if (res && res.status !== 503 && detailToMessage(res.data?.detail)) {
        setError(detailToMessage(res.data.detail));
        return;
      }
    } finally {
      setPhotoReading(false);
    }
    if (found) setText(found);
    if (found.trim().length < TEXT_MIN) {
      setError(t("photo_failed"));
      return;
    }
    await read(found);
  };

  return (
    <Box as="section" tone="sand" corner="card" data-testid={`form-fill-${form}`} className="p-4 space-y-3">
      <div className="flex items-start gap-3">
        <NotePencil size={24} aria-hidden="true" className="shrink-0 text-primary mt-0.5" />
        <div className="min-w-0 flex-1">
          {/* The title is the toggle: no new copy for an «open» button. */}
          <Title className="font-bold text-text">
            <Pressable
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => setOpen((v) => !v)}
              data-testid={`form-fill-${form}-toggle`}
              className="min-h-touch inline-flex items-center gap-1 text-start hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
            >
              {title}
              <CaretDown size={16} aria-hidden="true" className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
            </Pressable>
          </Title>
          <p className="text-sm text-fg-muted">{open ? intro : (shortIntro ?? intro)}</p>
        </div>
      </div>
      <div id={panelId} hidden={!open} className="space-y-3">
        <Textarea
          id={textId}
          aria-label={title}
          rows={6}
          maxLength={TEXT_MAX}
          value={text}
          onChange={(/** @type {any} */ e) => { setText(e.target.value); setError(""); }}
          disabled={photoReading}
          data-testid={`form-fill-${form}-text`}
        />
        {/* Above the photo button: a picked photo is sent at once. */}
        <AiNotice kind={photo ? "ai_fill_both" : "ai_fill_text"} testId={`form-fill-${form}-notice`} />
        {photo && (
          <div>
            <input ref={fileRef} type="file" accept={PHOTO_ACCEPT} className="sr-only" tabIndex={-1}
              aria-hidden="true" data-testid={`form-fill-${form}-photo-input`}
              onChange={(e) => onPhoto(e.target.files?.[0])} />
            <Button type="button" variant="secondary" size="sm" loading={photoReading} loadingText={t("photo_reading")} disabled={photoReading || reading}
              leadingIcon={<Camera size={16} aria-hidden="true" />}
              onClick={() => fileRef.current?.click()} data-testid={`form-fill-${form}-photo`} className="w-full sm:w-auto">
              {t("photo")}
            </Button>
            {photoReading && <LongWaitNote className="mt-2" />}
          </div>
        )}
        {error && <InlineMessage tone="error" size="sm">{error}</InlineMessage>}
        <ActionRow>
          <Button onClick={() => read()} loading={reading} loadingText={t("reading")} disabled={photoReading} data-testid={`form-fill-${form}-read`}>
            {t("read")}
          </Button>
          <Button variant="outlined" onClick={() => setOpen(false)}>{t("cancel")}</Button>
        </ActionRow>
      </div>
    </Box>
  );
}
