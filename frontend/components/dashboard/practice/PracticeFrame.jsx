// @ts-check
"use client";

/**
 * Module:   PracticeFrame
 * Purpose:  The one frame of a practice run, for any tool: the line that says
 *           nothing is kept, a switch between the business's side and the
 *           customer's, and at the end what to do next.
 * Does NOT: know what is practised (the caller passes both sides), or let the
 *           customer's side act: its links and buttons belong to a real order,
 *           so a tap there only repeats that this is a practice.
 * Related:  app/[locale]/producer/dashboard/orders/practice/
 * History:  MEH-4882 (creation).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import ActionRow from "@/components/ui/ActionRow";
import BackLink from "@/components/ui/BackLink";
import { buttonLook } from "@/components/ui/Button";
import PageTitle from "@/components/ui/PageTitle";
import PillTabs, { pillPanelId, pillTabId } from "@/components/ui/PillTabs";
import PreviewBanner from "@/components/ui/PreviewBanner";
import { Link } from "@/i18n/navigation";
import { showToast } from "@/lib/toast";

const PREFIX = "practice";

/**
 * @param {{
 *   business: import("react").ReactNode,
 *   buyer: import("react").ReactNode,
 *   ending?: string | null,
 *   ended: boolean,
 *   againHref: string,
 *   backHref: string,
 *   backLabel: string,
 *   backText: string,
 * }} props  ending: the closing line, when the run reached its end;
 *   backLabel: the link at the top · backText: the button at the end
 */
export default function PracticeFrame({ business, buyer, ending = null, ended, againHref, backHref, backLabel, backText }) {
  const t = useTranslations("dashboard.producer.practice");
  const [side, setSide] = useState("business");
  /** A tap on the customer's side: nothing opens, and a button says why.
   * @param {import("react").SyntheticEvent} event */
  function stop(event) {
    event.preventDefault();
    event.stopPropagation();
    if (/** @type {Element} */ (event.target).closest?.("a, button")) showToast.info(t("banner"), { id: "practice-inert" });
  }
  const tabs = [
    { value: "business", label: t("business") },
    { value: "buyer", label: t("buyer") },
  ];
  return (
    <div className="mx-auto max-w-xl space-y-4 px-4 py-4" data-testid="practice">
      <BackLink href={backHref} label={backLabel} />
      <PageTitle kind="tool">{t("title")}</PageTitle>
      <PreviewBanner data-testid="practice-banner">{t("banner")}</PreviewBanner>
      <PillTabs label={t("title")} tabs={tabs} value={side} onChange={setSide} idPrefix={PREFIX} equal />
      <div role="tabpanel" id={pillPanelId(PREFIX, side)} aria-labelledby={pillTabId(PREFIX, side)} data-testid={`practice-${side}`}>
        {side === "business" ? business : (
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- it only swallows the clicks (Enter and Space arrive as clicks too)
          <div onClickCapture={stop} onAuxClickCapture={stop} onSubmitCapture={stop}>{buyer}</div>
        )}
      </div>
      {ending && <p className="font-medium text-text" role="status" data-testid="practice-ending">{ending}</p>}
      {ended && (
        <ActionRow data-testid="practice-next">
          <Link href={againHref} className={buttonLook("primary", "md")} data-testid="practice-again">{t("again")}</Link>
          <Link href={backHref} className={buttonLook("outlined", "md")} data-testid="practice-back">{backText}</Link>
        </ActionRow>
      )}
    </div>
  );
}
