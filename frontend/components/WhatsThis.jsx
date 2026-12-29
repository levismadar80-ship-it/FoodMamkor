// @ts-check
"use client";

/**
 * Module:   WhatsThis
 * Purpose:  Reusable tap-to-expand "מה זה?" disclosure (MEH-1115). Business
 *           owners hit domain terms ("ערוץ ראשי", "טופס הזמנות", "קבוצת רכש")
 *           with no explanation at the point of decision — this renders a
 *           small text-link trigger that toggles a short explainer panel
 *           directly below it. Collapsed by default; tap/click only (no
 *           hover-only behavior — touch-first).
 * Does NOT: replace InfoTooltip.jsx — that is a hover/focus "i" bubble for
 *           one-line hints. WhatsThis is a persistent inline panel for
 *           multi-sentence explanations the owner may want to read slowly.
 * Related:  app/[locale]/producer/dashboard/edit/page.js (ContactChannelsCard
 *           ×2), app/[locale]/producer/dashboard/group-buys/page.js (header).
 *           `label` names what is explained, so two triggers on one card do
 *           not both read «מה זה?» to a screen reader.
 * History:  MEH-1115 (creation — producer-dashboard disclosure epic MEH-1089).
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";

// Next to a text link the trigger takes that link's underline (ui/Link.jsx).
const BESIDE_A_LINK = "font-medium decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current";

/**
 * `beside`: a link that shares the trigger's row; the panel still opens under
 * both, full width (MEH-4821).
 * @param {{ content: import("react").ReactNode, label?: string, className?: string, testId?: string, beside?: import("react").ReactNode }} props
 */
export default function WhatsThis({ content, label, className = "", testId, beside = null }) {
  const t = useTranslations("whats_this");
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className={className}>
      {/* MEH-1115: ≥44px tap target (DESIGN.md interactive sizing minimums);
          text-sm meets the ≥14px interactive-text floor. */}
      {/* Only with a neighbour: a flex row drops the few pixels of the text
          line, and «מה להכין» then ran into the heading above at 200% text. */}
      <div data-testid={testId && `${testId}-row`} className={beside ? "flex flex-wrap items-center gap-x-4" : undefined}>
        <Pressable
          type="button"
          data-testid={testId}
          aria-label={label ? `${t("trigger")} ${label}` : undefined}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className={`min-h-touch min-w-touch md:min-w-0 inline-flex items-center text-sm text-primary underline hover:text-primary-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-full transition ${beside ? BESIDE_A_LINK : "underline-offset-2"}`}
        >
          {t("trigger")}
        </Pressable>
        {beside}
      </div>
      {/* Kept mounted + hidden-toggled so aria-controls always resolves. */}
      <div
        id={panelId}
        hidden={!open}
        className="mb-2 max-w-read rounded-md bg-background-alt border border-border px-3 py-2 text-sm leading-relaxed text-text"
      >
        {content}
      </div>
    </div>
  );
}
