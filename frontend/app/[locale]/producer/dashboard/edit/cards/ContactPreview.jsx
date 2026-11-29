"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/ContactPreview
 * Purpose:  Show the owner, while she edits «ערוצי קשר», the business page's
 *           contact card exactly as customers will see it: the big primary
 *           button and the channel circles, from the UNSAVED form.
 * Does NOT: decide anything about the card: it renders the public ContactCard
 *           itself, so the preview cannot drift from the page. Nothing in it
 *           acts: `inert` keeps every link out of reach (no WhatsApp, no
 *           dialler, no click counted), and preview mode stops the circles.
 * Related:  ./ContactChannelsCard.jsx (the one caller) ·
 *           app/[locale]/producer/[id]/components/ContactCard.jsx ·
 *           lib/preview-mode.js.
 * History:  MEH-3999 (creation; Ariel Power could not tell what each field did).
 */

import { useTranslations } from "next-intl";
import ContactCard from "@/app/[locale]/producer/[id]/components/ContactCard";
import { PreviewModeProvider } from "@/lib/preview-mode";

const INERT = /** @type {Record<string, string>} */ ({ inert: "" });

/** @param {{ producer: Record<string, any> }} props */
export default function ContactPreview({ producer }) {
  const t = useTranslations("dashboard.producer.contact_channels");
  return (
    <section
      aria-labelledby="contact-preview-heading"
      className="mb-5 rounded-lg border border-border bg-background p-3"
      data-testid="contact-preview"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p id="contact-preview-heading" className="text-sm font-medium text-text">
          {t("preview_heading")}
        </p>
        <span className="rounded-full bg-surface px-2 py-0.5 text-xs text-fg-muted">{t("preview_live")}</span>
      </div>
      {/* MEH-3999: inert — a look, not a working button. React 18 drops a
          boolean `inert`, so the empty-string form is spread in. */}
      <div {...INERT}>
        <PreviewModeProvider>
          <ContactCard producer={producer} />
        </PreviewModeProvider>
      </div>
      <p className="mt-2 text-xs text-fg-muted">{t("preview_note")}</p>
    </section>
  );
}
