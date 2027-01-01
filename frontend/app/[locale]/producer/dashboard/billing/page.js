// @ts-check
"use client";

/**
 * Module:   producer/dashboard/billing/page
 * Purpose:  «המסלול שלכם»: where the business stands in billing. While a
 *           written notice runs it approves the payment terms; before one it
 *           reads that everything is free; after one it reads the track that
 *           runs, or that paid orders stopped until it approves (MEH-3180
 *           stage 3, business terms §4).
 * Touches:  GET /producers/me/billing/account.
 * Does NOT: hold the options or save one (components/producer/
 *           BillingTrackChoice.jsx), charge, or hold the receipt details
 *           (BillingReceiptDetails.jsx), the monthly summaries
 *           (BillingStatements.jsx) or the receipts (BillingReceipts.jsx,
 *           all in components/producer).
 * Related:  components/producer/OwnerAttentionCard.jsx (the row on the home
 *           that opens it); backend/app/services/billing_notice.py (the
 *           emails that link here); lib/business-features.js DASHBOARD_SUBPAGES.
 * History:  MEH-3180 (creation, 2026-12-23).
 *
 * States: loading · error with a retry · no notice · a notice (several tracks
 * · a launch joiner's one track; each waiting or approved) · a track that runs
 * · stopped with no approval (never charged · the reduced months ended) ·
 * opened again just now.
 */

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatDate } from "@/lib/format-date";
import { MyBillingAccountProducersMeBillingAccountGetResponse as AccountOut } from "@/lib/generated/api.zod";
import { addDays } from "@/lib/order-date";
import { rescueBagsEnabled } from "@/lib/rescue";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { SkeletonRows } from "@/components/Skeleton";
import ListLoadError from "@/components/ui/ListLoadError";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import DisclosureRow from "@/components/ui/DisclosureRow";
import BillingTrackChoice, { ThresholdNote, TrackHint, TrackLabel } from "@/components/producer/BillingTrackChoice";
import BillingReceiptDetails from "@/components/producer/BillingReceiptDetails";
import BillingReceipts from "@/components/producer/BillingReceipts";
import BillingStatements from "@/components/producer/BillingStatements";
import DashboardPage from "@/components/ui/DashboardPage";
import InlineMessage from "@/components/ui/InlineMessage";
import Link from "@/components/ui/Link";

/** @typedef {import("@/components/producer/BillingTrackChoice").BillingAccount} BillingAccount */

/**
 * A saved approval takes the form away, so the message that replaces it takes
 * the focus. @param {{ focus: boolean, [key: string]: any }} props
 */
function SavedMessage({ focus, ...rest }) {
  const message = useRef(/** @type {HTMLElement | null} */ (null));
  useEffect(() => {
    if (focus) message.current?.focus();
  }, [focus]);
  return <InlineMessage ref={message} tabIndex={-1} tone="success" {...rest} />;
}

/** @param {{ account: BillingAccount, onSaved: (account: BillingAccount) => void }} props */
function NoticeState({ account, onSaved }) {
  const [savedNow, setSavedNow] = useState(false);
  const t = useTranslations("dashboard.producer.billing");
  const locale = useLocale();
  const until = /** @type {string} */ (account.choose_until);
  const startsOn = addDays(until, 1);
  const dates = { start: formatDate(startsOn, locale), until: formatDate(until, locale), percent: account.prices.subscriber_booking_percent };
  const joiner = account.reduced_rate;
  // Charged already: this notice is the end of a launch joiner's reduced rate.
  const reducedEnds = account.state !== "notice";
  const lead = reducedEnds ? "notice_lead_reduced_ends" : "notice_lead";
  return (
    <>
      <p className="mb-3 text-text" data-testid="billing-notice-lead">
        {t(joiner ? "notice_lead_joiner" : lead, dates)}
      </p>
      {!reducedEnds && (
        <p className="mb-3 text-text" data-testid="billing-counted">
          {t("counted", { bags: rescueBagsEnabled() ? "on" : "off" })}
        </p>
      )}
      {joiner && (
        // «המסלול שלכם מ-…» only once it is approved.
        <TrackCard account={account} track={account.offered[0]} startsOn={account.approved ? startsOn : null} />
      )}
      {joiner && account.approved ? (
        // One track: once approved there is nothing left to change.
        <>
          <SavedMessage focus={savedNow} className="mt-4" data-testid="billing-track-saved">
            {t("saved_joiner", dates)}
          </SavedMessage>
          <ThresholdNote account={account} track={account.offered[0]} />
        </>
      ) : (
        <>
          {joiner && <ApproveOnly />}
          <BillingTrackChoice account={account} startsOn={startsOn} onSaved={(next) => { setSavedNow(true); onSaved(next); }} />
        </>
      )}
    </>
  );
}

/** A launch joiner picks no track, only ticks. */
function ApproveOnly() {
  const t = useTranslations("dashboard.producer.billing");
  return <p className="mt-4 text-text" data-testid="billing-approve-only">{t("no_choice_joiner")}</p>;
}

/** No approval by the last day: paid orders wait for one. @param {{ account: BillingAccount, onSaved: (account: BillingAccount) => void }} props */
function StoppedState({ account, onSaved }) {
  const t = useTranslations("dashboard.producer.billing");
  const locale = useLocale();
  const since = /** @type {string} */ (account.stopped_since);
  const joiner = account.reduced_rate;
  return (
    <>
      <p className="mb-3 text-text" data-testid="billing-stopped">
        {t(account.reduced_ended ? "stopped_reduced_ended" : "stopped", {
          since: formatDate(since, locale),
          last: formatDate(addDays(since, -1), locale),
        })}
      </p>
      <p className="mb-6 text-text">{t("stopped_reopen")}</p>
      {joiner && <TrackCard account={account} track={account.offered[0]} startsOn={null} />}
      {joiner && <ApproveOnly />}
      <BillingTrackChoice account={account} startsOn={null} onSaved={onSaved} />
    </>
  );
}

/** `fold`: once the track runs, how it is counted opens on a tap. Before an
 * approval the same words stay in sight: they are what the owner agrees to.
 * @param {{ account: BillingAccount, track: import("@/components/producer/BillingTrackChoice").Track, startsOn: string | null, fold?: boolean }} props */
function TrackCard({ account, track, startsOn, fold = false }) {
  const t = useTranslations("dashboard.producer.billing");
  const locale = useLocale();
  return (
    <Card as="section" data-testid="billing-running">
      {startsOn && (
        <p className="text-sm text-fg-muted">
          {t("running_since", { start: formatDate(startsOn, locale) })}
        </p>
      )}
      <Heading level={2} size={3} className="mt-1">
        <TrackLabel account={account} track={track} />
      </Heading>
      {fold ? (
        <DisclosureRow label={t("how_counted")} testId="billing-how-counted" className="mt-3">
          <p className="text-sm text-text">
            <TrackHint account={account} track={track} />
          </p>
          <ThresholdNote account={account} track={track} />
        </DisclosureRow>
      ) : (
        <p className="mt-1 text-sm text-text">
          <TrackHint account={account} track={track} />
        </p>
      )}
    </Card>
  );
}

/** @param {{ account: BillingAccount, onSaved: (account: BillingAccount) => void }} props */
function AccountState({ account, onSaved }) {
  const t = useTranslations("dashboard.producer.billing");
  const tDash = useTranslations("dashboard.producer");
  const charged = account.state !== "launch";
  // The form is gone once a late approval is saved, so its message lives here.
  const [reopened, setReopened] = useState(false);
  // Missing details are asked for near the top; known ones are looked up last,
  // after the sums. Set once per visit, so saving does not move the form.
  const [detailsLast] = useState(Boolean(account.receipt_details));
  // Either list may turn out to be empty, and its loading rows would then close
  // above what already shows: both arrive, then they and all below them show.
  const [arrived, setArrived] = useState({ statements: false, receipts: false });
  const waiting = charged && !(arrived.statements && arrived.receipts);
  const details = account.receipts_open && <BillingReceiptDetails account={account} onSaved={onSaved} />;
  let body = (
    <p className="text-text" data-testid="billing-free">
      {t("free")}
    </p>
  );
  if (account.choose_until) body = <NoticeState account={account} onSaved={onSaved} />;
  else if (account.stopped_since)
    body = (
      <StoppedState
        account={account}
        onSaved={(next) => {
          setReopened(true);
          onSaved(next);
        }}
      />
    );
  else if (charged && account.track)
    body = <TrackCard account={account} track={account.track} startsOn={account.track_starts_on} fold />;
  return (
    <div data-testid="billing-content">
      {reopened && (
        <SavedMessage focus className="mb-4" data-testid="billing-reopened">
          {t("saved_late")}
        </SavedMessage>
      )}
      {body}
      {!detailsLast && details}
      {waiting && <div className="mt-8" data-route-loader=""><SkeletonRows lines={2} label={tDash("loading_data")} testId="billing-history-loading" /></div>}
      <div hidden={waiting}>
        {/* Nothing was ever charged at «launch», so there is no summary or receipt to read. */}
        {charged && <BillingStatements onRead={() => setArrived((now) => ({ ...now, statements: true }))} />}
        {charged && <BillingReceipts onRead={() => setArrived((now) => ({ ...now, receipts: true }))} />}
        {detailsLast && details}
        <p className="mt-6 text-sm">
          <Link href="/join/pricing" className="inline-flex min-h-touch items-center">{t("all_prices")}</Link>
        </p>
      </div>
    </div>
  );
}

export default function ProducerDashboardBillingPage() {
  const router = useRouter();
  const t = useTranslations("dashboard.producer");
  const { user, loading: authLoading } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const allowed = !authLoading && user?.role === "producer";
  const read = useKeyedRead(allowed ? `${user.id}|${attempt}` : null, () =>
    api.get("/producers/me/billing/account").then((r) => AccountOut.parse(r.data)),
  );

  useEffect(() => {
    if (!authLoading && !allowed) router.push("/login");
  }, [authLoading, allowed, router]);
  if (!allowed) return null;

  return (
    <DashboardPage
      template="form"
      data-testid="billing-page"
      back={{ href: "/producer/dashboard", label: t("back_to_dashboard") }}
      title={t("billing.title")}
    >
      {read.error ? (
        <ListLoadError message={t("billing.load_error")} onRetry={() => setAttempt((n) => n + 1)} testId="billing-error" className="pb-5" align="start" />
      ) : null}
      {read.loading && <SkeletonRows lines={2} label={t("loading_data")} testId="billing-loading" />}
      {/* Keyed: another account signing in never meets the last one's details. */}
      {read.data && !read.error && !read.loading && <AccountState key={user.id} account={read.data} onSaved={read.setData} />}
    </DashboardPage>
  );
}
