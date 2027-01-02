// @ts-check
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { LinkBreak } from "@phosphor-icons/react";

import api from "@/lib/api";
import { isRefusal } from "@/lib/errors";
import LoadFailedPage from "@/components/LoadFailedPage";
import Link from "@/components/ui/Link";
import Box from "@/components/ui/Box";
import { Link as NavLink } from "@/i18n/navigation";
import { buttonLook } from "@/components/ui/Button";
import { isClaimCode } from "@/lib/claim-return";
import { currentPriceList, pricingCopyValues, PRICING_PATH } from "@/lib/pricing";
import Heading from "@/components/ui/Heading";
import PreviewBanner from "@/components/ui/PreviewBanner";
import { PreviewModeProvider } from "@/lib/preview-mode";
import ProducerDetail from "@/app/[locale]/producer/[id]/ProducerDetail";
import StatusPage from "@/components/StatusPage";
import BrandLoader from "@/components/BrandLoader";
import MoreDetails from "@/components/join/MoreDetails";
import { useContactUs } from "@/components/ContactUsLink";
import { uiNames } from "@/components/ui/UiNames";

/**
 * Module:   DraftPreviewClient
 * Purpose:  Show a business the page we prepared for it, from the read-only
 *           link the admin sent (MEH-3377).
 * Touches:  GET /producer-preview/<token> and, MEH-4181, its /events
 *           (backend/app/routers/producer_draft_preview.py): the draft's
 *           events, which the public /events leaves out until the page is live.
 * Does NOT: hand the payload to ProducerDetail's own fetch. It fetches here
 *           and passes `initialProducer`, because a dead link has to become
 *           the «לא פעיל» page below and ProducerDetail's own miss renders
 *           «בית העסק הזה לא נמצא» — true of the public page, wrong here.
 * Related:  app/[locale]/producer/dashboard/preview/PreviewClient.jsx (the
 *           owner's preview; same PreviewModeProvider, so favourite and share
 *           are hidden and the contact buttons do nothing) ·
 *           components/admin/DraftPreviewLinkPanel.jsx (where the link is made).
 *
 * Four states: loading → the page (valid link) | the dead-link page (expired,
 * published, claimed, deleted or mistyped — the server answers one 404 for all) |
 * «did not load» with a retry (no connection, 429, 5xx: the link may be fine).
 */
// A draft has no experiences (they need an owner account) and no group buys.
const NO_ACTIVITIES = { events: [], experiences: [], groupBuys: [] };

export default function DraftPreviewClient({ token }) {
  const t = useTranslations("draft_preview");
  const tA11y = useTranslations("a11y");
  const contact = useContactUs("business");
  // undefined = loading, null = dead link, object = the draft.
  const [producer, setProducer] = useState(undefined);
  const [activities, setActivities] = useState(NO_ACTIVITIES);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const code = encodeURIComponent(token);
    // MEH-4181: both before the page paints, so «אירועים» never lands late.
    // A failed events read is no events — the page itself still shows.
    Promise.all([
      api.get(`/producer-preview/${code}`),
      api
        .get(`/producer-preview/${code}/events`)
        .then((r) => (Array.isArray(r.data) ? r.data : []))
        .catch(() => /* the preview shows the page without its events; lib/api.js reported a 5xx */ []),
    ])
      .then(([page, events]) => {
        if (cancelled) return;
        setActivities({ ...NO_ACTIVITIES, events });
        setProducer(page.data?.id ? page.data : null);
      })
      .catch((error) => {
        if (cancelled) return;
        if (isRefusal(error)) setProducer(null);
        else setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [token, attempt]);

  if (failed) {
    const retry = () => {
      setFailed(false);
      setAttempt((n) => n + 1);
    };
    return <LoadFailedPage testid="draft-preview-load-failed" onRetry={retry} />;
  }

  if (producer === undefined) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center" data-testid="draft-preview-loading">
        <BrandLoader label={tA11y("loading")} />
      </div>
    );
  }

  if (producer === null) {
    return (
      <StatusPage
        testid="draft-preview-invalid"
        icon={LinkBreak}
        title={t("invalid.title")}
        body={t("invalid.body")}
        primary={contact}
      />
    );
  }

  return (
    <div className="max-w-7xl mx-auto" data-testid="draft-preview">
      <PreviewBanner data-testid="draft-preview-banner" className="mx-4 mt-4 mb-2">
        {t("banner")}
      </PreviewBanner>
      <AboutMehamakor token={token} />
      <PreviewModeProvider eventLinks={false}>
        <ProducerDetail initialProducer={producer} initialActivities={activities} activitiesFixed />
      </PreviewModeProvider>
    </div>
  );
}

/**
 * MEH-4506 (Sapir 09/12): a business's first question on this page is what
 * it costs (משק חביב asked it the same day). The words follow the billing
 * phase, so the launch sentence goes away by itself when billing starts.
 */
function PriceLine() {
  const t = useTranslations("pricing.preview");
  const tPricing = useTranslations("pricing");
  const key = currentPriceList().phase === "launch" ? "launch" : "billing";
  return (
    <p className="leading-relaxed mt-2" data-testid="draft-preview-price">
      {t(key, pricingCopyValues())}{" "}
      <Link href={PRICING_PATH}>{tPricing("link_full")}</Link>
    </p>
  );
}

/**
 * MEH-4136 follow-up (02/12): the business opened this from a message by
 * someone it does not know. Say what Mehamakor is, that the page was built
 * from its own posts, and what to do next, before the page itself.
 * MEH-4370 (Sapir 06/12): and how to take the page into her own account,
 * from this same link: /c/<this code> opens the usual claim flow, so the
 * outreach message no longer carries a second link.
 * @param {{ token: string }} props
 */
function AboutMehamakor({ token }) {
  const t = useTranslations("draft_preview.about");
  const tJoin = useTranslations("join");
  return (
    <Box as="section" tone="white"
      aria-labelledby="draft-preview-about-title"
      data-testid="draft-preview-about"
      className="mx-4 mb-2 px-4 py-3 text-sm text-text text-start"
    >
      <Heading level={2} size={4} variant="sans" id="draft-preview-about-title" className="font-semibold mb-1">
        {t("title")}
      </Heading>
      <p className="leading-relaxed">{t("body")}</p>
      {/* Stays in the open: it says the business can ask to delete the page. */}
      <p className="leading-relaxed mt-2">{t("built")}</p>
      <p className="leading-relaxed mt-2 font-medium">{uiNames(t("approve"))}</p>
      {/* MEH-4370: only a short /v/ code claims; an old JWT link gets no button. */}
      {isClaimCode(token) && (
        <div className="mt-3" data-testid="draft-preview-claim">
          <p className="leading-relaxed">{t("claim_text")}</p>
          <NavLink
            href={`/c/${token}`}
            data-testid="draft-preview-claim-link"
            className={`${buttonLook("primary", "sm")} mt-2 w-full sm:w-auto`}
          >
            {t("claim_cta")}
          </NavLink>
        </div>
      )}
      {/* The store itself has to show on the first phone screen: what it costs
          is one tap away. */}
      <MoreDetails label={t("more")} testId="draft-preview-more">
        <PriceLine />
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
          <Link href="/about" className="tap-area">
            {t("who")}
          </Link>
          <Link href="/join" className="tap-area">
            {tJoin("how.eyebrow")}
          </Link>
        </p>
      </MoreDetails>
    </Box>
  );
}
