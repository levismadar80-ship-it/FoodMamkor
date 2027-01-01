// @ts-check
"use client";

/**
 * Module:   OwnerWelcomeCard
 * Purpose:  The «ברוכים הבאים למהמקור» card at the top of the dashboard home
 *           for a new business (≤ 30 days old), closed for good on «סגירה».
 *           One card, like Shopify's setup guide: a line from the team, the
 *           three stages of a page (מכינים · בבדיקה · באוויר) with the current
 *           one marked, the setup checklist inside it (`children`), what
 *           happens next in this stage, and that stage's buttons.
 * Does NOT: decide when it shows (hooks/useWhatsNew.js useOwnerWelcome), own
 *           the checklist (ProfileCompletenessCard, passed as children), or
 *           pick a contact channel — «שאלה? כתבו לנו» opens the one contact
 *           sheet (SupportContactSheet), which lists every channel.
 * History:  MEH-3200 (creation) · MEH-3720 (question line opens the support
 *           sheet) · MEH-4467 (Sapir 9/12: one card with stages and the
 *           checklist inside; «צוות מהמקור»; no «להשלמת העמוד» on a complete
 *           page; copy approved word for word) · MEH-4467 (23/12: once live,
 *           one line, «שיתוף העמוד» and «סגירה». The page is one tap away in
 *           the tabs and the team in «צריכים עזרה?» at the end of the home).
 */

import Pressable from "@/components/ui/Pressable";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonLook } from "@/components/ui/button-look";
import Notice from "@/components/ui/Notice";
import { ShareNetwork } from "@phosphor-icons/react";

const STAGES = /** @type {const} */ (["draft", "pending", "live"]);

const OUTLINED = buttonLook("outlined", "sm");

/**
 * @param {{ stage: "draft" | "pending" | "live" }} props
 */
function StageBar({ stage }) {
  const t = useTranslations("dashboard.producer.welcome_card");
  const current = STAGES.indexOf(stage);
  return (
    // role="list": Safari drops list semantics once list-style is none.
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- Safari/VoiceOver drops an unstyled list's role (above)
    <ol role="list" aria-label={t("stages_label")} className="grid grid-cols-3 gap-1.5 mt-4" data-testid="owner-welcome-stages">
      {STAGES.map((key, i) => (
        <li
          key={key}
          aria-current={i === current ? "step" : undefined}
          data-testid="owner-welcome-stage"
          className={`text-xs text-balance ${i === current ? "font-semibold text-primary" : "text-fg-muted"}`}
        >
          <span
            aria-hidden="true"
            className={`block h-1.5 rounded-full mb-1.5 ${i <= current ? "bg-primary" : "bg-border"}`}
          />
          {t(`stages.${key}`)}
        </li>
      ))}
    </ol>
  );
}

/**
 * @param {{
 *   onClose: () => void,
 *   onSupport?: () => void,
 *   stage?: "draft" | "pending" | "live" | null,
 *   children?: import("react").ReactNode,
 * }} props
 * `stage` null (a status outside the three, e.g. rejected) shows no stage bar,
 * no stage text and no stage buttons. `children` is the setup checklist while it has something to do.
 */
export default function OwnerWelcomeCard({ onClose, onSupport, stage = null, children = null }) {
  const t = useTranslations("dashboard.producer.welcome_card");
  const close = (
    <Pressable
      type="button"
      onClick={onClose}
      data-testid="owner-welcome-close"
      className="ms-auto min-h-touch inline-flex items-center px-2 rounded text-sm text-fg-muted hover:text-text focus-ring"
    >
      {t("close")}
    </Pressable>
  );
  if (stage === "live") {
    return (
      <Card as="section"
        data-testid="owner-welcome"
        data-stage={stage}
        aria-label={t("title")}
        className="mb-4"
      >
        <p className="text-sm text-text" data-testid="owner-welcome-next">
          {t("next.live")}
        </p>
        {children}
        <div className="flex items-center gap-3 mt-3">
          <Link href="/producer/dashboard/share" data-testid="owner-welcome-share" className={OUTLINED}>
            <ShareNetwork size={16} aria-hidden="true" />
            {t("share")}
          </Link>
          {close}
        </div>
      </Card>
    );
  }
  return (
    <Card as="section" tone="highlight"
      data-testid="owner-welcome"
      data-stage={stage ?? undefined}
      aria-labelledby="owner-welcome-heading"
      className="mb-6"
    >
      <Heading level={2} size={4} id="owner-welcome-heading">
        {t("title")}
      </Heading>
      <p className="text-sm text-text mt-2">{t("body")}</p>
      {stage && <StageBar stage={stage} />}
      {children}
      {stage && (
        <Notice as="p" className="mt-4" data-testid="owner-welcome-next">
          {t(`next.${stage}`)}
        </Notice>
      )}
      {stage === "pending" && (
        <div className="flex flex-wrap items-center gap-3 mt-4">
          <Link href="/producer/dashboard/preview" data-testid="owner-welcome-preview" className={OUTLINED}>
            {t("preview")}
          </Link>
        </div>
      )}
      <div className="flex items-center gap-3 mt-3">
        {/* MEH-3720: opens the one «צרו קשר» sheet, every channel in it. */}
        {onSupport && (
          <Pressable
            type="button"
            onClick={onSupport}
            data-testid="owner-welcome-support"
            className="min-h-touch inline-flex items-center text-sm text-fg-muted underline decoration-[1.5px] underline-offset-[5px] decoration-current/35 hover:text-text text-start focus-ring rounded"
          >
            {t("question")}
          </Pressable>
        )}
        {close}
      </div>
    </Card>
  );
}
