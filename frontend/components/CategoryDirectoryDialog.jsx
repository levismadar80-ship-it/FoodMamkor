// @ts-check
"use client";

/**
 * Purpose: The «all categories» directory: a bottom sheet on the phone, a dialog on desktop.
 */
import CloseButton from "@/components/ui/CloseButton";
import { useTranslations } from "next-intl";
import Dialog from "@/components/ui/Dialog";

/**
 * «כל הקטגוריות» directory: a bottom sheet on the phone, a centred dialog on
 * desktop. The title is a dialog heading (content role), not a home row, so it
 * lives outside app/[locale]/home where every h2 is a row heading.
 * @param {{ open: boolean, onClose: () => void, title: string, children?: import("react").ReactNode }} props
 */
export default function CategoryDirectoryDialog({ open, onClose, title, children }) {
  const t = useTranslations();
  return (
    <Dialog open={open} onClose={onClose} mobileSheet size="lg" title={title} titleEnd={<CloseButton data-autofocus onClick={onClose} label={t("common.aria.close")} />}
      testId="home-category-directory">
      {children}
    </Dialog>
  );
}
