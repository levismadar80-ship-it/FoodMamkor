// @ts-check
"use client";

/**
 * Module:   BillingTrackChoice
 * Purpose:  How the business goes on once billing starts: the tracks its
 *           written notice offers, what happens with no choice, and saving
 *           one (terms §11 «nochoice», «early»). MEH-3180 stage 3.
 * Touches:  POST /producers/me/billing/track.
 * Does NOT: read the account (dashboard/billing/page.js does), take payment,
 *           or hold a price: every number is in `account.prices`, the list the
 *           business will be charged by.
 * Related:  backend/app/services/billing_notice.py `track_words` (the same
 *           options in the emails), app/[locale]/producer/dashboard/billing/page.js.
 * History:  MEH-3180 (creation, 2026-12-23).
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import api from "@/lib/api";
import { ChooseBillingTrackProducersMeBillingTrackPostResponse as AccountOut } from "@/lib/generated/api.zod";
import { detailToMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import { formatAgorot } from "@/lib/money";
import { rescueBagsEnabled } from "@/lib/rescue";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import RadioCard from "@/components/ui/RadioCard";

/** @typedef {import("zod").infer<typeof AccountOut>} BillingAccount */
/** @typedef {BillingAccount["offered"][number]} Track */

/** The message key of a track. @param {Track} track @param {boolean} reduced */
const trackKey = (track, reduced) =>
  track === "commission" && reduced ? "commission_reduced" : track;

/** @param {{ account: BillingAccount, track: Track }} props */
export function TrackLabel({ account, track }) {
  const t = useTranslations("dashboard.producer.billing");
  // The two names the price page already uses.
  const tPricing = useTranslations("pricing.page");
  if (track === "page_only") return tPricing("stay_title");
  if (track === "commission" && !account.reduced_rate) return tPricing("fee_price", { percent: account.prices.paid_booking_percent });
  return t(`track.${trackKey(track, account.reduced_rate)}`);
}

/** What the track costs and allows. @param {{ account: BillingAccount, track: Track }} props */
export function TrackHint({ account, track }) {
  const t = useTranslations("dashboard.producer.billing");
  const { prices, reduced_rate: reduced } = account;
  const lower = track === "monthly" || track === "yearly" || reduced;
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
 * @param {{
 *   account: BillingAccount,
 *   startsOn: string,
 *   onSaved: (account: BillingAccount) => void,
 * }} props
 */
export default function BillingTrackChoice({ account, startsOn, onSaved }) {
  const t = useTranslations("dashboard.producer.billing");
  const locale = useLocale();
  // Her choice for the day after the notice. A track that already runs is not one.
  const chosen = account.track_starts_on === startsOn ? account.track : null;
  // A launch joiner's reduced rate stands without a choice; nobody else is given
  // a preselected option: a choice about money is made, not left in place.
  const [picked, setPicked] = useState(chosen ?? (account.must_choose ? null : "commission"));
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
    if (!picked) {
      setError(t("pick_first"));
      /** @type {HTMLFormElement} */ (event.currentTarget).querySelector("input")?.focus();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const answer = await api.post("/producers/me/billing/track", {
        track: picked,
        price_list_version: account.prices.version,
      });
      onSaved(AccountOut.parse(answer.data)); // rule 19
      setSaved(true);
    } catch (/** @type {any} */ err) {
      setError(detailToMessage(err?.response?.data?.detail) ?? t("save_error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} noValidate data-testid="billing-track-form">
      <fieldset>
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
      </fieldset>
      {chosen === null && (
        <p className="mt-4 text-sm text-text" data-testid="billing-no-choice">
          {account.must_choose
            ? t("no_choice", { until, percent: account.prices.paid_booking_percent })
            : t("no_choice_joiner")}
        </p>
      )}
      {chosen !== null && picked === chosen && !saved && !error && (
        <p className="mt-4 text-sm text-text" data-testid="billing-choice-kept">
          {t("choice_kept", { until })}
        </p>
      )}
      <div className="mt-5">
        <Button type="submit" loading={saving}>
          {t("save")}
        </Button>
      </div>
      {error && <InlineMessage className="mt-3">{error}</InlineMessage>}
      {saved && (
        <InlineMessage tone="success" className="mt-3" data-testid="billing-track-saved">
          {t("saved", { start: formatDate(startsOn, locale), until })}
        </InlineMessage>
      )}
    </form>
  );
}
