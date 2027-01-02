// @ts-check
"use client";

/**
 * Module:   BillingTrackChoice
 * Purpose:  How the business approves the payment terms: the tracks it can
 *           pick, the empty tick on the updated terms, and saving both (terms
 *           §4 «nochoice»). Without the tick nothing is saved or charged.
 *           A launch joiner has one track and only ticks (§4 «early»).
 *           MEH-3180 stage 3.
 * Touches:  POST /producers/me/billing/track.
 * Does NOT: read the account or say what happens without an approval
 *           (dashboard/billing/page.js does both), take payment,
 *           or hold a price: every number is in `account.prices`, the list the
 *           business will be charged by.
 * Related:  backend/app/services/billing_notice.py `track_words` (the same
 *           options in the emails), app/[locale]/producer/dashboard/billing/page.js.
 * History:  MEH-3180 (creation, 2026-12-23; «page only» dropped, and the
 *           approval added, 24/12).
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import api from "@/lib/api";
import { ChooseBillingTrackProducersMeBillingTrackPostResponse as AccountOut } from "@/lib/generated/api.zod";
import { detailToMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import { BUSINESS_TERMS_PATH } from "@/lib/legal-paths";
import { formatAgorot } from "@/lib/money";
import { rescueBagsEnabled } from "@/lib/rescue";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import InlineMessage from "@/components/ui/InlineMessage";
import Link from "@/components/ui/Link";
import RadioCard from "@/components/ui/RadioCard";

/** @typedef {import("zod").infer<typeof AccountOut>} BillingAccount */
/** @typedef {BillingAccount["offered"][number]} Track */

/** The message key of a track. @param {Track} track @param {boolean} reduced */
const trackKey = (track, reduced) =>
  track === "commission" && reduced ? "commission_reduced" : track;

/** @param {{ account: BillingAccount, track: Track }} props */
export function TrackLabel({ account, track }) {
  const t = useTranslations("dashboard.producer.billing");
  // The name the price page already uses.
  const tPricing = useTranslations("pricing.page");
  if (track === "commission" && !account.reduced_rate) return tPricing("fee_title");
  return t(`track.${trackKey(track, account.reduced_rate)}`);
}

/** Does the track pay the lower rates? @param {BillingAccount} account @param {Track | null} track */
const paysLess = (account, track) => track === "monthly" || track === "yearly" || account.reduced_rate;

/**
 * What the commission is on, with an example at the rate of the track (the
 * plain one until a track is picked). Same words as the emails
 * (billing_notice.py `_threshold_words`).
 * @param {{ account: BillingAccount, track: Track | null }} props
 */
export function ThresholdNote({ account, track }) {
  const t = useTranslations("dashboard.producer.billing");
  const { prices } = account;
  const percent = paysLess(account, track) ? prices.subscriber_booking_percent : prices.paid_booking_percent;
  const amount = prices.threshold_paid_bookings_agorot;
  // Like the price page's example (lib/pricing.js `monthAbove`).
  const above = amount * 3;
  return (
    <p className="my-4 text-text" data-testid="billing-threshold">
      {t("threshold", {
        freeAmount: formatAgorot(amount),
        percent,
        above: formatAgorot(above),
        fee: formatAgorot(Math.round(((above - amount) * percent) / 100)),
      })}
    </p>
  );
}

/** What the track costs and allows. @param {{ account: BillingAccount, track: Track }} props */
export function TrackHint({ account, track }) {
  const t = useTranslations("dashboard.producer.billing");
  const { prices, reduced_rate: reduced } = account;
  const lower = paysLess(account, track);
  const bags = rescueBagsEnabled() ? "on" : "off";
  return t(`hint.${trackKey(track, reduced)}`, {
    bags,
    commission: t("commission", {
      bags,
      percent: lower ? prices.subscriber_booking_percent : prices.paid_booking_percent,
      fee: formatAgorot(lower ? prices.subscriber_bag_fee_agorot : prices.rescue_bag_fee_agorot),
    }),
    price: formatAgorot(
      track === "yearly" ? prices.subscription_yearly_agorot : prices.subscription_monthly_agorot,
    ),
    months: prices.launch_joiner_months,
  });
}

/**
 * `startsOn` is the day after the notice, or null once paid orders stopped:
 * an approval then starts the same day.
 * @param {{
 *   account: BillingAccount,
 *   startsOn: string | null,
 *   onSaved: (account: BillingAccount) => void,
 * }} props
 */
export default function BillingTrackChoice({ account, startsOn, onSaved }) {
  const t = useTranslations("dashboard.producer.billing");
  const locale = useLocale();
  // Her choice for the day after the notice. A track that already runs is not one.
  const chosen = account.approved ? account.track : null;
  // A launch joiner has one track and nothing to pick.
  const only = account.reduced_rate ? account.offered[0] : null;
  // Nothing is preselected: a choice about money is made, not left in place.
  const [picked, setPicked] = useState(only ?? chosen);
  // Empty every time, also after an earlier approval: each save is a new one.
  const [approved, setApproved] = useState(false);
  const [unticked, setUnticked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const until = formatDate(account.choose_until, locale);

  const pick = (/** @type {Track} */ track) => {
    setPicked(track);
    setSaved(false);
    setError(null);
  };

  const save = async (/** @type {import("react").FormEvent} */ event) => {
    event.preventDefault();
    const form = /** @type {HTMLFormElement} */ (event.currentTarget);
    if (!picked) {
      setError(t("pick_first"));
      form.querySelector("input")?.focus();
      return;
    }
    if (!approved) {
      setUnticked(true);
      /** @type {HTMLElement | null} */ (form.querySelector("#billing-approve"))?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const answer = await api.post("/producers/me/billing/track", {
        track: picked,
        price_list_version: account.prices.version,
        terms_accepted: true,
      });
      onSaved(AccountOut.parse(answer.data)); // rule 19
      setSaved(true);
      setApproved(false);
    } catch (/** @type {any} */ err) {
      setError(detailToMessage(err?.response?.data?.detail) ?? t("save_error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} noValidate data-testid="billing-track-form">
      {!only && <fieldset aria-describedby={error && !picked ? "billing-track-error" : undefined}>
        <legend className="mb-3 font-semibold text-text">{t("legend")}</legend>
        <div className="space-y-3">
          {account.offered.map((track) => (
            <RadioCard
              key={track}
              id={`billing-track-${track}`}
              name="billing_track"
              value={track}
              label={<TrackLabel account={account} track={track} />}
              hint={<TrackHint account={account} track={track} />}
              hintSize="sm"
              checked={picked === track}
              disabled={saving}
              onPick={pick}
            />
          ))}
        </div>
      </fieldset>}
      {chosen === null && startsOn && (
        <p className="mt-4 text-text" data-testid="billing-no-choice">
          {t(account.state === "notice" ? "no_choice" : "no_choice_reduced_ends", { until, start: formatDate(startsOn, locale) })}
        </p>
      )}
      {chosen !== null && picked === chosen && !saved && !error && (
        <p className="mt-4 text-sm text-text" data-testid="billing-choice-kept">
          {t("choice_kept", { until })}
        </p>
      )}
      <ThresholdNote account={account} track={picked} />
      <Checkbox
        id="billing-approve"
        data-testid="billing-approve"
        className="mt-3 flex items-start gap-2 text-text"
        boxClassName="mt-0.5"
        required
        checked={approved}
        disabled={saving}
        invalid={unticked}
        aria-describedby={unticked ? "billing-approve-error" : undefined}
        onChange={(/** @type {any} */ e) => {
          setApproved(e.target.checked);
          setUnticked(false);
          setSaved(false);
        }}
      >
        <span>
          {t.rich("approve", {
            terms: (chunks) => (
              <Link href={`${BUSINESS_TERMS_PATH}#pricing`} target="_blank" className="text-primary text-link">{chunks}</Link>
            ),
          })}
        </span>
      </Checkbox>
      {unticked && (
        <InlineMessage id="billing-approve-error" className="ps-7 text-start">
          {t("approve_first")}
        </InlineMessage>
      )}
      <div className="mt-5">
        <Button type="submit" loading={saving}>
          {t("save")}
        </Button>
      </div>
      {error && <InlineMessage id="billing-track-error" className="mt-3">{error}</InlineMessage>}
      {saved && startsOn && (
        <InlineMessage tone="success" className="mt-3" data-testid="billing-track-saved">
          {t("saved", { start: formatDate(startsOn, locale), until })}
        </InlineMessage>
      )}
    </form>
  );
}
