// @ts-check
"use client";
/**
 * Module:   RescueLeftoverCard
 * Purpose:  What was not collected once a window closed (MEH-2703): give it
 *           away (share, the town's food-rescue group) and report how many
 *           were given.
 * States:   closed (how many, and that they can be given away) · open · given
 *           away (the closed row says so too).
 * Does NOT: store who received it: the business picks the contact or group on
 *           its own phone.
 * Related:  components/dashboard/RescueTab.jsx (the totals and the PUT) ·
 *           lib/share-link.js (one share sequence, MEH-2996)
 * History:  MEH-4480 (taken out of RescueTab.jsx, and moved from the bottom of
 *           the screen to right under the code box: it is the last thing the
 *           business does in the day) · MEH-4821 (one closed row under today's
 *           bags: it pushed the orders still waiting down, Sapir 01/01/2027).
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import RescueNotice from "@/components/dashboard/RescueNotice";
import Button, { buttonLook } from "@/components/ui/Button";
import DisclosureRow from "@/components/ui/DisclosureRow";
import ExternalLink from "@/components/ui/ExternalLink";
import Pressable from "@/components/ui/Pressable";
import Heading from "@/components/ui/Heading";
import Select from "@/components/ui/Select";
import { leftoverGroupUrl } from "@/lib/rescue";
import { shareOrCopyText } from "@/lib/share-link";
import { showToast } from "@/lib/toast";
import MarkedText from "@/components/ui/MarkedText";

/**
 * @param {{
 *   total: number, donated: number, businessName: string, city?: string, busy: boolean,
 *   onDonated: (qty: number) => void, notice: import("./RescueNotice").Notice,
 * }} props
 */
export default function RescueLeftoverCard({ total, donated, businessName, city = "", busy, onDonated, notice }) {
  const t = useTranslations("rescue.dashboard");
  const tCommon = useTranslations("common");
  const tShare = useTranslations("share");
  const tCopied = useTranslations("dashboard.producer.vanity_link");
  // How many of the leftover bags were given away; null = all of them.
  const [picked, setPicked] = useState(/** @type {number | null} */ (null));
  const qty = picked === null ? total : Math.min(picked, total);

  async function share() {
    const text = t("leftover_share_text", { count: total, name: businessName, city });
    const outcome = await shareOrCopyText({ data: { text }, copyText: text });
    if (outcome === "copied") showToast.success(tCopied("copied"));
  }

  return (
    <section className="bg-surface-card border border-border rounded-md px-4" data-testid="rescue-leftover" data-notice-scope="leftover">
      <DisclosureRow
        className="!border-t-0"
        summaryTestId="rescue-leftover-toggle"
        label={<Heading level={3} size={4} data-testid="rescue-leftover-count">{t("leftover_title", { count: total })}</Heading>}
        sub={donated > 0 ? t("leftover_done", { count: donated }) : t("leftover_hint", { count: total })}
      >
      <div className="space-y-3 pb-4 pt-1">
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
        {/* Without the business name the text would carry an empty slot. */}
        {businessName && (
          <Button onClick={share} data-testid="rescue-leftover-share" className="w-full">
            {tShare("trigger")}
          </Button>
        )}
        <ExternalLink href={leftoverGroupUrl(city)} newTab data-testid="rescue-leftover-link" className={`${buttonLook("outlined")} ${businessName ? "" : "col-span-2"}`}>
          {t("leftover_link")}
        </ExternalLink>
      </div>
      <div className="border-t border-border pt-3">
        {donated > 0 ? (
          <p className="text-sm text-text" data-testid="rescue-leftover-done">
            <MarkedText mark="done">{t("leftover_done", { count: donated })}</MarkedText>{" "}
            <Pressable tapArea onClick={() => onDonated(0)} busy={busy} data-testid="rescue-leftover-undo" className="text-link text-primary font-medium disabled:opacity-50">
              {tCommon("undo")}
            </Pressable>
          </p>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-24">
              <Select label={t("leftover_qty_label")} value={qty} onChange={(/** @type {any} */ e) => setPicked(Number(e.target.value))} data-testid="rescue-leftover-qty" size="md">
                {Array.from({ length: total }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </Select>
            </div>
            <Button variant="outlined" onClick={() => onDonated(qty)} busy={busy} data-testid="rescue-leftover-donated">
              {t("leftover_donated")}
            </Button>
          </div>
        )}
        <RescueNotice notice={notice} at="leftover" />
      </div>
      </div>
      </DisclosureRow>
    </section>
  );
}
