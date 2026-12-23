// @ts-check
"use client";

/**
 * Module:   VanityLinkCard
 * Purpose:  «החנות של העסק» — the business's short public link with «העתקה» and
 *           «שתפו» (the phone's own share sheet).
 * Does NOT: decide when it shows — the caller gates it (approved, complete,
 *           not an organizer).
 * Related:  app/[locale]/producer/dashboard/share/page.js (its one caller).
 * History:  MEH-53 (creation, on the dashboard home); MEH-2827 PR 8 («שתפו»);
 *           MEH-3064 (failed copy says so); MEH-3767 (moved from the home to
 *           «שיתוף», next to the QR card); MEH-4386 (titled «החנות של העסק»
 *           with one line saying the page is the website of a business that
 *           has none; «הזמנות» is named only when it takes site orders);
 *           MEH-4459 (a «?» next to the title says why sharing the link
 *           helps, with Google's own explanation as the source).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { SITE_URL } from "@/lib/env";
import { shareOrCopy } from "@/lib/share-link";
import { copyOrThrow } from "@/lib/clipboard";
import { showToast } from "@/lib/toast";
import { Question } from "@phosphor-icons/react";
import Popover from "@/components/ui/Popover";
import Link from "@/components/ui/Link";
import Pressable from "@/components/ui/Pressable";
import IconButton from "@/components/ui/IconButton";
import CopyLabel from "@/components/ui/CopyLabel";

// MEH-4459: the source the «?» cites. Google's own page, in Hebrew where
// Google has a translation (it falls back to English otherwise).
const GOOGLE_HOW_SEARCH_WORKS =
  "https://developers.google.com/search/docs/fundamentals/how-search-works?hl=he";

/** @param {{ slug: string, takesOrders?: boolean }} props */
export default function VanityLinkCard({ slug, takesOrders = false }) {
  const t = useTranslations("dashboard.producer.vanity_link");
  const url = `${SITE_URL}/p/${slug}`;
  const [copied, setCopied] = useState(false);

  // MEH-3064: a failed copy says so — this one used to do nothing at all
  // (no catch: an unhandled rejection and a dead button).
  const tFollowers = useTranslations("sweep_tail.followers");
  const copy = () => {
    copyOrThrow(url)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => showToast.error(tFollowers("share_error")));
  };

  // MEH-2827 PR 8: «שתפו» opens the phone's own share sheet — Instagram
  // stories matter most to food businesses and are reachable only there. The
  // existing message rides as text, the link only as `url`. No sheet (most
  // desktops) → the same copy as the button beside it.
  const tShare = useTranslations("share");
  // MEH-2884: the same helper the insights followers card uses.
  const share = () =>
    shareOrCopy({ url, text: t("wa_text_template", { url: "" }).trim(), copy });

  return (
    <div className="bg-surface border border-border rounded-lg p-5">
      <div className="flex items-center gap-1.5 mb-1">
        <p className="text-sm font-medium text-text">{t("label")}</p>
        <WhyShare />
      </div>
      <p data-testid="vanity-hint" className="text-sm text-fg-muted leading-relaxed mb-3">
        {t(takesOrders ? "hint_orders" : "hint")}
      </p>
      <div className="flex items-center gap-2 bg-green-50 rounded-md px-3 py-2 mb-3">
        <span className="text-sm text-primary font-mono flex-1 truncate" dir="ltr">{url}</span>
      </div>
      <div className="flex gap-2">
        <Pressable
          onClick={copy}
          data-testid="vanity-copy"
          className="flex-1 min-h-touch md:min-h-8 text-sm border border-border rounded-sm px-3 py-1.5 hover:border-primary transition"
        >
          <CopyLabel copied={copied} label={t("copy_cta")} copiedLabel={t("copied")} />
        </Pressable>
        <Pressable
          type="button"
          onClick={share}
          data-testid="vanity-share"
          className="min-h-touch md:min-h-0 flex-1 text-sm text-center rounded-full px-3 py-1.5 bg-primary text-background hover:bg-primary-dark transition"
        >
          {tShare("trigger")}
        </Pressable>
      </div>
    </div>
  );
}

/**
 * MEH-4459 (Sapir 08/12): owners may doubt that sharing the link helps them,
 * so the claim carries its reason and its source.
 */
function WhyShare() {
  const t = useTranslations("dashboard.producer.vanity_link");
  const tCommon = useTranslations("common.aria");
  return (
    <Popover
      trigger={
        <IconButton
          type="button"
          data-testid="vanity-why"
          label={t("why_title")}
          className="tap-area inline-flex items-center justify-center w-6 h-6 rounded-full text-fg-muted hover:text-primary"
        >
          <Question size={16} aria-hidden="true" />
        </IconButton>
      }
      role="dialog"
      sheetOnMobile
      closeLabel={tCommon("close")}
      contentTestId="vanity-why-content"
      contentClassName="w-64 flex flex-col gap-1.5"
      sheetContentClassName="flex flex-col gap-2"
    >
      <span className="block font-bold text-sm text-text">{t("why_title")}</span>
      <span className="block text-sm leading-relaxed">{t("why_body")}</span>
      <Link
        href={GOOGLE_HOW_SEARCH_WORKS}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold text-sm"
      >
        {t("why_source")}
      </Link>
    </Popover>
  );
}
