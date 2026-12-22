// @ts-check
"use client";

/**
 * Purpose: The «all categories» directory: a bottom sheet on the phone, a dialog on desktop.
 */
import { useId } from "react";
import { X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Dialog from "@/components/ui/Dialog";
import Pressable from "@/components/ui/Pressable";
import SectionHeading from "@/components/ui/SectionHeading";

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
        <SectionHeading id={titleId} size="content">{title}</SectionHeading>
        <Pressable data-autofocus type="button" onClick={onClose} aria-label={t("common.aria.close")}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-text hover:bg-background-alt focus-ring">
          <X size={20} aria-hidden="true" />
        </Pressable>
      </div>
      {children}
    </Dialog>
  );
}
