// @ts-check
"use client";

/**
 * Module:   SentAddress
 * Purpose:  The address someone just typed, shown back in the shape of the
 *           field it was typed in, so a typo is seen before waiting for a mail.
 *           `onEdit` adds «תיקון» inside the box; without it the box only shows.
 * Does NOT: say whether an account or a mail exists for it (MEH-328).
 */
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import SmallTitle from "@/components/ui/SmallTitle";

/** @param {{ email: string, onEdit?: () => void }} props */
export default function SentAddress({ email, onEdit }) {
  const t = useTranslations("auth.sent_address");
  return (
    <div className="grid gap-2">
      <SmallTitle>{t("label")}</SmallTitle>
      <div
        className="flex items-center justify-between gap-2 min-h-touch border border-border rounded-md bg-surface-card ps-3 pe-1"
        data-testid="sent-address"
      >
        <bdi dir="ltr" className="min-w-0 [overflow-wrap:anywhere] py-2 text-text">{email}</bdi>
        {onEdit && (
          <Button variant="text" size="sm" className="shrink-0" onClick={onEdit} aria-label={t("edit_label")} data-testid="sent-address-edit">
            {t("edit")}
          </Button>
        )}
      </div>
    </div>
  );
}
