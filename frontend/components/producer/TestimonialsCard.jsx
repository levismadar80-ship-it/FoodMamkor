// @ts-check
"use client";

/**
 * Module:   TestimonialsCard
 * Purpose:  «המלצות שקיבלת» — the owner uploads screenshots of customer praise
 *           (WhatsApp, Facebook), sees each one's status, and deletes her own.
 *           An approved one appears on her page under «עליי» (MEH-4271).
 * Touches:  GET / POST / DELETE /producers/me/testimonials.
 * Does NOT: approve anything (admin, /admin/testimonials), or turn a
 *           screenshot into a review — the nudge after an upload points her
 *           to RequestReviewCard's link, which sits above this card.
 * Related:  backend/app/routers/testimonials.py · app/[locale]/producer/
 *           dashboard/reviews/page.js (where it mounts).
 * History:  MEH-4271 (creation, chunk 3).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Quotes, Camera } from "@phosphor-icons/react";
import api from "@/lib/api";
import { PERSON_PHOTO_ACCEPT } from "@/lib/upload-limits";
import { detailToMessage } from "@/lib/errors";
import { MyTestimonialSchema, MyTestimonialsSchema } from "@/lib/api-responses";
import Button, { buttonLook } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import ListLoadError from "@/components/ui/ListLoadError";
import { useAskFirst } from "@/lib/use-ask-first";
import SHARED from "@/lib/server-constants.json";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190

// backend/app/limits.py MAX_TESTIMONIAL_IMAGES, read from the generated constants.
const MAX = SHARED.max_testimonial_images;

/** @param {{ item: { id: string, url: string, status: string }, onDelete: (id: string) => void, busy: boolean }} props */
function PraiseShot({ item, onDelete, busy }) {
  const t = useTranslations("dashboard.producer.testimonials");
  const tProducer = useTranslations("dashboard.producer");
  const tone = item.status === "approved" ? "text-primary" : item.status === "rejected" ? "text-error" : "text-fg-muted";
  return (
    <li className="w-28 shrink-0" data-testid="testimonial-item" data-status={item.status}>
      {/* raw img: an uploaded preview that may be the local placeholder fallback (as AdminLogoField). */}
      {/* eslint-disable-next-line @next/next/no-img-element -- an owner's screenshot preview Cloudinary already sized; next/image would resize it a second time */}
      <img src={optimizeCloudinary(item.url, { width: 320 })} alt={t("image_alt")} className="w-28 h-40 object-cover rounded-md border border-border bg-surface" />
      <p className={`text-xs mt-1 leading-snug ${tone}`}>{t(item.status)}</p>
      <Button variant="text" size="sm" type="button" busy={busy} onClick={() => onDelete(item.id)} data-testid="testimonial-delete">
        {tProducer("manage_events.action_delete")}
      </Button>
    </li>
  );
}

export default function TestimonialsCard() {
  const t = useTranslations("dashboard.producer.testimonials");
  // Shared words reuse their existing keys (messages-hygiene-guard).
  const tProducer = useTranslations("dashboard.producer");
  const tError = useTranslations("error");
  const tAsk = useTranslations("ask_first");
  const { ask, question } = useAskFirst();
  const [items, setItems] = useState(/** @type {any[] | null} */ (null));
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [nudge, setNudge] = useState(false);

  useEffect(() => {
    let alive = true;
    api
      .get("/producers/me/testimonials")
      .then((r) => {
        const parsed = MyTestimonialsSchema.safeParse(r.data); // rule 19
        if (alive) parsed.success ? setItems(parsed.data) : setLoadFailed(true);
      })
      .catch(() => alive && setLoadFailed(true));
    return () => {
      alive = false;
    };
  }, [attempt]);

  const retry = () => {
    setLoadFailed(false);
    setAttempt((n) => n + 1);
  };

  /** @param {unknown} err */
  const fail = (err) => setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tError("generic"));

  /** @param {import("react").ChangeEvent<HTMLInputElement>} e */
  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await api.post("/producers/me/testimonials", fd);
      const parsed = MyTestimonialSchema.safeParse(r.data);
      if (!parsed.success) throw new Error("bad testimonial payload");
      setItems((rows) => [...(rows || []), parsed.data]);
      setNudge(true);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  /** @param {string} id */
  const handleDelete = async (id) => {
    setBusy(true);
    setError(null);
    try {
      await api.delete(`/producers/me/testimonials/${id}`);
      setItems((rows) => (rows || []).filter((r) => r.id !== id));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const count = items?.length ?? 0;
  return (
    <Card as="section" padding="lg" data-testid="testimonials-card" className="mt-6">
      <Quotes size={24} className="text-primary mb-2" aria-hidden="true" />
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <Heading level={2} size={4}>{t("title")}</Heading>
        {items && <span className="text-xs text-fg-muted tabular-nums" data-testid="testimonials-count">{tProducer("staff.count", { count, max: MAX })}</span>}
      </div>
      <p className="text-xs text-fg-muted mb-4">{t("hint", { max: MAX })}</p>
      {loadFailed && <ListLoadError inline message={tProducer("section_errors.tools")} onRetry={retry} testId="testimonials-load-error" />}
      {items && items.length > 0 && (
        <ul className="flex gap-3 overflow-x-auto pb-2 mb-3" data-testid="testimonials-list">
          {items.map((it) => (
            <PraiseShot key={it.id} item={it} onDelete={(id) => ask({ title: tAsk("testimonial.title"), body: tAsk("no_restore"), confirm: tAsk("testimonial.confirm"), run: () => handleDelete(id) })} busy={busy} />
          ))}
        </ul>
      )}
      {items && count < MAX && (
        <label className="inline-flex rounded-full focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2 focus-within:ring-offset-surface">
          <input type="file" accept={PERSON_PHOTO_ACCEPT} className="sr-only" onChange={handleFile} disabled={busy} data-testid="testimonials-input" />
          <span className={`${buttonLook("primary", "sm")} cursor-pointer whitespace-nowrap`}>
            <Camera size={16} aria-hidden="true" />
            {busy ? tProducer("kashrut.uploading") : t("upload_cta")}
          </span>
        </label>
      )}
      {nudge && <p className="text-sm text-text mt-3" data-testid="testimonials-nudge">{t("nudge")}</p>}
      {error && <InlineMessage tone="error" className="mt-2">{error}</InlineMessage>}
      {question}
    </Card>
  );
}
