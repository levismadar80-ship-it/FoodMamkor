// @ts-check
"use client";

/**
 * Purpose: The «all categories» directory: a bottom sheet on the phone, a dialog on desktop.
 */
import { useId } from "react";
import { useTranslations } from "next-intl";
import Dialog from "@/components/ui/Dialog";
import WindowHead from "@/components/ui/WindowHead";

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
      <WindowHead id={titleId} title={title} onClose={onClose} closeLabel={t("common.aria.close")} autofocusClose className="mb-3" />
      {children}
    </Dialog>
  );
}
