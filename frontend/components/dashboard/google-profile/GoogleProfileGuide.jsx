// @ts-check
"use client";

/**
 * Module:   GoogleProfileGuide
 * Purpose:  The steps to open or fix a Google Business Profile, the business
 *           page's link to paste into it, and Google's rule on review
 *           incentives (MEH-3641). A shop that takes orders here also gets
 *           the step for Google's own order link (MEH-4467).
 * Does NOT: call Google — it is copy and two links. The link and check
 *           halves are GoogleProfileLink.jsx and GoogleProfileCheck.jsx.
 * History:  MEH-3641 (creation)
 */

import { useTranslations } from "next-intl";
import { ArrowSquareOut, Copy } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import useCopied from "@/lib/use-copied";
import ExternalLink from "@/components/ui/ExternalLink";

const GOOGLE_BUSINESS_URL = "https://business.google.com/";
const STEPS = /** @type {const} */ (["step_1", "step_2", "step_3"]);
const STEPS_WITH_ORDERS = /** @type {const} */ (["step_1", "step_2", "step_order_link", "step_3"]);

/**
 * @param {{ pageUrl?: string | null, takesOrders?: boolean }} props  pageUrl: null = not
 *   approved yet; undefined = unknown. The order step needs both: it pastes the same link.
 */
export default function GoogleProfileGuide({ pageUrl, takesOrders = false }) {
  const t = useTranslations("google_profile");
  const { copy, copied, failed } = useCopied({ ms: null });

  return (
    <Card as="section" padding="lg" data-testid="google-profile-guide">
      <Heading level={2} size={3} className="mb-3">{t("guide_title")}</Heading>
      <ol className="list-decimal ps-5 space-y-2 text-sm text-text">
        {(pageUrl && takesOrders ? STEPS_WITH_ORDERS : STEPS).map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap gap-3 items-center">
        <ExternalLink
          href={GOOGLE_BUSINESS_URL}
          newTab
          data-testid="google-profile-open-google"
          className="tap-area inline-flex items-center gap-1 text-sm font-medium text-primary text-link"
        >
          {t("open_google")}
          <ArrowSquareOut size={16} aria-hidden="true" />
        </ExternalLink>
        {pageUrl ? (
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<Copy size={16} aria-hidden="true" />} data-testid="google-profile-copy-link"
            onClick={() => copy(pageUrl)}
          >
            {t("copy_link")}
          </Button>
        ) : pageUrl === null ? (
          <p className="text-sm text-fg-muted">{t("link_after_approval")}</p>
        ) : null}
      </div>
      {copied && (
        <InlineMessage tone="success" size="sm" className="mt-2">{t("copied")}</InlineMessage>
      )}
      {failed && pageUrl && (
        <p className="mt-2 text-sm text-fg-muted" dir="ltr">{pageUrl}</p>
      )}
      <p data-testid="google-profile-review-rule" className="mt-4 text-sm text-fg-muted">
        {t("review_rule")}
      </p>
    </Card>
  );
}
