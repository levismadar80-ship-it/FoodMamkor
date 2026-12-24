// @ts-check
"use client";

/**
 * Module:   producer/dashboard/billing/page
 * Purpose:  «המסלול שלכם»: where the business stands in billing. While a
 *           written notice runs it chooses how to go on; before one it reads
 *           that everything is free; after one it reads the track that runs
 *           (MEH-3180 stage 3, terms §11).
 * Touches:  GET /producers/me/billing/account.
 * Does NOT: hold the options or save one (components/producer/
 *           BillingTrackChoice.jsx), charge, or hold the receipt details
 *           (BillingReceiptDetails.jsx) or the monthly summaries
 *           (BillingStatements.jsx, both in components/producer).
 * Related:  components/producer/OwnerAttentionCard.jsx (the row on the home
 *           that opens it); backend/app/services/billing_notice.py (the
 *           emails that link here); lib/business-features.js DASHBOARD_SUBPAGES.
 * History:  MEH-3180 (creation, 2026-12-23).
 *
 * States: loading · error with a retry · no notice · must choose · launch
 * joiner (nothing to do) · chosen, can still change · a track that runs.
 */

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatDate } from "@/lib/format-date";
import { MyBillingAccountProducersMeBillingAccountGetResponse as AccountOut } from "@/lib/generated/api.zod";
import { formatAgorot } from "@/lib/money";
import { addDays } from "@/lib/order-date";
import { rescueBagsEnabled } from "@/lib/rescue";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { SkeletonRows } from "@/components/Skeleton";
import ListLoadError from "@/components/ui/ListLoadError";
import BillingTrackChoice, { TrackHint, TrackLabel } from "@/components/producer/BillingTrackChoice";
import BillingReceiptDetails from "@/components/producer/BillingReceiptDetails";
import BillingStatements from "@/components/producer/BillingStatements";
import DashboardPage from "@/components/ui/DashboardPage";
import Link from "@/components/ui/Link";

/** @typedef {import("@/components/producer/BillingTrackChoice").BillingAccount} BillingAccount */

/** When a month carries no commission at all. @param {{ account: BillingAccount }} props */
function Threshold({ account }) {
  const t = useTranslations("dashboard.producer.billing");
  return (
    <p className="mb-6 text-text" data-testid="billing-threshold">
      {t("threshold", { amount: formatAgorot(account.prices.threshold_paid_bookings_agorot) })}
    </p>
  );
}

/** @param {{ account: BillingAccount, onSaved: (account: BillingAccount) => void }} props */
function NoticeState({ account, onSaved }) {
  const t = useTranslations("dashboard.producer.billing");
  const locale = useLocale();
  const until = /** @type {string} */ (account.choose_until);
  const startsOn = addDays(until, 1);
  const dates = { start: formatDate(startsOn, locale), until: formatDate(until, locale), percent: account.prices.subscriber_booking_percent };
  // Charged already: this notice is the end of a launch joiner's reduced rate.
  const reducedEnds = account.state !== "notice";
  const lead = reducedEnds ? "notice_lead_reduced_ends" : "notice_lead";
  return (
    <>
      <p className="mb-3 text-text" data-testid="billing-notice-lead">
        {t(account.must_choose ? lead : "notice_lead_joiner", dates)}
      </p>
      {!reducedEnds && (
        <p className="mb-3 text-text" data-testid="billing-counted">
          {t("counted", { bags: rescueBagsEnabled() ? "on" : "off" })}
        </p>
      )}
      <Threshold account={account} />
      {account.must_choose ? (
        <BillingTrackChoice account={account} startsOn={startsOn} onSaved={onSaved} />
      ) : (
        <>
          <TrackCard account={account} track="commission" startsOn={startsOn} />
          <p className="mt-4 text-text" data-testid="billing-nothing-to-do">{t("no_choice_joiner")}</p>
        </>
      )}
    </>
  );
}

/** @param {{ account: BillingAccount, track: import("@/components/producer/BillingTrackChoice").Track, startsOn: string | null }} props */
function TrackCard({ account, track, startsOn }) {
  const t = useTranslations("dashboard.producer.billing");
  const locale = useLocale();
  return (
    <section className="rounded-lg border border-border bg-surface p-4" data-testid="billing-running">
      <p className="text-sm text-fg-muted">
        {t("running_since", { start: formatDate(startsOn, locale) })}
      </p>
      <h2 className="mt-1 text-lg font-semibold text-text">
        <TrackLabel account={account} track={track} />
      </h2>
      <p className="mt-1 text-sm text-text">
        <TrackHint account={account} track={track} />
      </p>
    </section>
  );
}

/** @param {{ account: BillingAccount, onSaved: (account: BillingAccount) => void }} props */
function AccountState({ account, onSaved }) {
  const t = useTranslations("dashboard.producer.billing");
  const charged = account.state !== "launch";
  let body = (
    <p className="text-text" data-testid="billing-free">
      {t("free")}
    </p>
  );
  if (account.choose_until) body = <NoticeState account={account} onSaved={onSaved} />;
  else if (charged && account.track)
    body = (
      <>
        <Threshold account={account} />
        <TrackCard account={account} track={account.track} startsOn={account.track_starts_on} />
      </>
    );
  return (
    <div data-testid="billing-content">
      {body}
      {account.receipts_open && <BillingReceiptDetails account={account} onSaved={onSaved} />}
      {/* Nothing was ever charged at «launch», so there is no summary to read. */}
      {charged && <BillingStatements />}
      <p className="mt-6 text-sm">
        <Link href="/join/pricing" className="inline-flex min-h-touch items-center">{t("all_prices")}</Link>
      </p>
    </div>
  );
}

export default function ProducerDashboardBillingPage() {
  const router = useRouter();
  const t = useTranslations("dashboard.producer");
  const tQr = useTranslations("qr_card");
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
      back={{ href: "/producer/dashboard", label: tQr("back") }}
      title={t("billing.title")}
    >
      {read.error ? (
        <ListLoadError message={t("billing.load_error")} onRetry={() => setAttempt((n) => n + 1)} testId="billing-error" className="py-5" />
      ) : null}
      {read.loading && <SkeletonRows lines={2} label={t("loading_data")} testId="billing-loading" />}
      {/* Keyed: another account signing in never meets the last one's details. */}
      {read.data && !read.error && !read.loading && <AccountState key={user.id} account={read.data} onSaved={read.setData} />}
    </DashboardPage>
  );
}
