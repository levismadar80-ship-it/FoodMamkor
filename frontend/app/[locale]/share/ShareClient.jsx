// @ts-check
"use client";

import { useTranslations } from "next-intl";
import ShareSiteActions from "@/components/ShareSiteActions";
import SectionHeading from "@/components/ui/SectionHeading";
import Divided from "@/components/ui/Divided";

/**
 * Module:   ShareClient
 * Purpose:  The «ספרו עלינו» section: heading, intro, and the shared site
 *           share actions. Since MEH-2827 PR 5 it lives on /recommend (under
 *           the form, and under the thank-you panel after a send) — one
 *           «help us grow» page instead of two. /share redirects there.
 *           `line` (24/12/2026): under the form it is one text link, so the form's
 *           own button is the only one on the page. The full block follows a send.
 * Does NOT: hold share logic (components/ShareSiteActions.jsx) or any
 *           donation/payment element (MEH-1159).
 * Related:  app/[locale]/recommend/RecommendClient.jsx (the only consumer) ·
 *           app/[locale]/share/route.js (the 308 to #share)
 * History:  MEH-1160 (creation, /share page body) · MEH-2827 PR 5 (became a
 *           section; actions extracted to ShareSiteActions)
 */
/** @param {{ line?: boolean }} props */
export default function ShareClient({ line = false }) {
  const t = useTranslations("share_page");
  if (line) {
    return (
      <div id="share" data-testid="recommend-share" className="mt-6 text-center scroll-mt-24">
        <ShareSiteActions layout="line" />
      </div>
    );
  }
  return (
    <Divided as="section" size="lg"
      id="share"
      aria-labelledby="share-heading"
      data-testid="recommend-share"
      className="mt-12 scroll-mt-24"
    >
      <SectionHeading id="share-heading" size="content" tone="primary">
        {t("h1")}
      </SectionHeading>
      <p className="mt-2 text-base leading-relaxed text-fg-muted">{t("intro")}</p>
      <ShareSiteActions layout="full" className="mt-5" />
    </Divided>
  );
}
