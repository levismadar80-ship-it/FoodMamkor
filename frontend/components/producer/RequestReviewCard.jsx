// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import { ChatCircleText } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import { ReviewInviteLinkSchema } from "@/lib/api-responses";
import Button from "@/components/ui/Button";
import { copyOrThrow } from "@/lib/clipboard";
import { Link } from "@/i18n/navigation";
import { REVIEWS_GUIDE_PATH } from "@/lib/owner-guides";
import CopyLabel from "@/components/ui/CopyLabel";

/**
 * Module:   RequestReviewCard
 * Purpose:  «בקשו ביקורת מלקוחות» — gives an approved business the signed link
 *           she pastes into her own WhatsApp chat with a customer. Opening it
 *           unlocks the review form without a recorded WhatsApp click.
 * Touches:  GET /producers/me/review-link (read only; re-mints a 30-day token
 *           per call, no DB write — producer_me.py get_review_invite_link).
 * Does NOT: send anything to anyone. There is no outbound message; the owner
 *           copies the link and sends it herself (parent card's design
 *           decision). Does not verify the token — reviews.py does, on submit.
 *           Renders for approved businesses only; the caller gates on
 *           `status === "approved"` because the endpoint 403s otherwise.
 * Related:  components/ReviewsSection.jsx + lib/review-invite.js (the
 *           customer side); app/[locale]/producer/dashboard/followers/page.js
 *           (the copy-link pattern this mirrors, incl. the rejected-clipboard
 *           toast).
 * History:  MEH-1428 chunk 2 (MEH-2330). 29/11/2026: link to the «איך לבקש
 *           ביקורות» guide under the button (Refs MEH-3429).
 *
 * The link is fetched on mount, not on click: Safari only lets
 * clipboard.writeText run inside the user gesture, and an await between the
 * tap and the write can lose it. The strings are the approved wording, verbatim.
 */
export default function RequestReviewCard() {
  const t = useTranslations("dashboard.producer.request_review");
  const tError = useTranslations("error");
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef(null);

  useEffect(() => {
    let alive = true;
    api
      .get("/producers/me/review-link")
      .then((r) => {
        // Rule 19: a malformed payload is an error, never a clipboard value.
        const parsed = ReviewInviteLinkSchema.safeParse(r.data);
        if (!alive) return;
        if (parsed.success) setUrl(parsed.data.url);
        else setFailed(true);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      clearTimeout(copiedTimer.current);
    };
  }, []);

  const handleCopy = () => {
    if (!url) return;
    // No clipboard API at all (insecure context, some in-app WebViews) is the
    // same outcome as a rejected write: say so, don't throw from the handler.
    copyOrThrow(url)
      .then(() => {
        setCopied(true);
        clearTimeout(copiedTimer.current);
        copiedTimer.current = setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => showToast.error(tError("generic")));
  };

  return (
    <section
      data-testid="request-review-card"
      className="bg-surface border border-border rounded-lg p-5 mt-6"
    >
      <ChatCircleText size={24} className="text-primary mb-2" aria-hidden="true" />
      <h2 className="font-headline-md text-lg font-bold mb-1">{t("title")}</h2>
      <p className="text-sm text-text mb-2">{t("body")}</p>
      <p className="text-xs text-fg-muted mb-4">{t("hint")}</p>
      {failed ? (
        <p data-testid="request-review-error" className="text-sm text-fg-muted" role="alert">
          {tError("generic")}
        </p>
      ) : (
        <Button
          type="button"
          data-testid="request-review-copy"
          onClick={handleCopy}
          disabled={!url}
          variant="primary" size="sm"
        >
          <CopyLabel copied={copied} label={t("cta")} copiedLabel={t("cta_copied")} />
        </Button>
      )}
      <Link
        href={REVIEWS_GUIDE_PATH}
        data-testid="request-review-guide-link"
        className="flex items-center min-h-touch mt-1 text-sm font-semibold text-primary underline-offset-2 hover:underline focus-ring w-fit"
      >
        {t("guide_link")}
      </Link>
    </section>
  );
}
