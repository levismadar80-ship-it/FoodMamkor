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
 *           with one line under it, the same for every business since MEH-4467);
 *           MEH-4459 (a «?» next to the title says why sharing the link
 *           helps, with Google's own explanation as the source); MEH-4467
 *           (copying is the icon at the end of the link, Sapir 30/12; shown
 *           without https://, copied whole).
 */

import ActionButton from "@/components/ui/ActionButton";
import Box from "@/components/ui/Box";
import { useTranslations } from "next-intl";
import { SITE_URL } from "@/lib/env";
import { shareOrCopy } from "@/lib/share-link";
import { copyText } from "@/lib/clipboard";
import { showToast } from "@/lib/toast";
import { Question } from "@phosphor-icons/react";
import Popover from "@/components/ui/Popover";
import Card from "@/components/ui/Card";
import Link from "@/components/ui/Link";
import IconButton from "@/components/ui/IconButton";
import CopyButton from "@/components/ui/CopyButton";
import { LinkText } from "@/components/ui/CopyLine";

// MEH-4459: the source the «?» cites. Google's own page, in Hebrew where
// Google has a translation (it falls back to English otherwise).
const GOOGLE_HOW_SEARCH_WORKS =
  "https://developers.google.com/search/docs/fundamentals/how-search-works?hl=he";

/** @param {{ slug: string }} props */
export default function VanityLinkCard({ slug }) {
  const t = useTranslations("dashboard.producer.vanity_link");
  const url = `${SITE_URL}/p/${slug}`;
  // Shown without the scheme so it fits one line of a phone; copied whole.
  const shown = url.replace(/^https?:\/\//, "");
  const tFollowers = useTranslations("sweep_tail.followers");
  const tShare = useTranslations("share");

  // MEH-2827 PR 8: «שתפו» opens the phone's own share sheet — Instagram
  // stories matter most to food businesses and are reachable only there. The
  // existing message rides as text, the link only as `url`. No sheet (most
  // desktops) → a copy, and a toast that says so (MEH-3064: a failed one too).
  const copy = async () => {
    if (await copyText(url)) showToast.success(tFollowers("share_toast"));
    else showToast.error(tFollowers("share_error"));
  };
  // MEH-2884: the same helper the insights followers card uses.
  const share = () =>
    shareOrCopy({ url, text: t("wa_text_template", { url: "" }).trim(), copy });

  return (
    <Card padding="lg">
      <div className="flex items-center gap-1.5 mb-1">
        <p className="text-sm font-medium text-text">{t("label")}</p>
        <WhyShare />
      </div>
      <p data-testid="vanity-hint" className="text-sm text-fg-muted leading-relaxed mb-3">
        {t("hint")}
      </p>
      <Box tone="green" bare className="mb-3 flex flex-wrap items-center gap-1 ps-3">
        <span id="vanity-url" className="min-w-0 flex-1 py-2 text-sm text-primary [overflow-wrap:anywhere]" dir="ltr"><LinkText url={shown} /></span>
        <CopyButton
          value={url}
          testId="vanity"
          describedBy="vanity-url"
          variant="ghost"
          iconOnly
          className="min-w-touch shrink-0"
          labels={{ copy: t("copy_cta"), copied: t("copied"), copyFailed: tFollowers("share_error") }}
        />
      </Box>
      <ActionButton action="share" variant="primary" onClick={share} className="w-full sm:w-auto" data-testid="vanity-share">
        {tShare("trigger")}
      </ActionButton>
    </Card>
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
