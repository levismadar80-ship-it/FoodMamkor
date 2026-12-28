// @ts-check
"use client";

/**
 * Purpose: The «all categories» directory: a bottom sheet on the phone, a dialog on desktop.
 */
import CloseButton from "@/components/ui/CloseButton";
import { useId } from "react";
import { useTranslations } from "next-intl";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";

/**
 * «כל הקטגוריות» directory: a bottom sheet on the phone, a centred dialog on
 * desktop. The title is a dialog heading (content role), not a home row, so it
 * lives outside app/[locale]/home where every h2 is a row heading.
 * @param {{ open: boolean, onClose: () => void, title: string, children?: import("react").ReactNode }} props
 */
export default function CategoryDirectoryDialog({ open, onClose, title, children }) {
  const t = useTranslations();
  const titleId = useId();
  return (
    <Dialog open={open} onClose={onClose} mobileSheet size="lg" labelledBy={titleId}
      testId="home-category-directory">
      <div className="mb-3 flex items-center justify-between gap-2">
        <Heading level={2} size={3} id={titleId}>{title}</Heading>
        <CloseButton data-autofocus onClick={onClose} label={t("common.aria.close")} className="-me-3" />
      </div>
      {children}
    </Dialog>
  );
}
