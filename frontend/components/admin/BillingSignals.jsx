// @ts-check
"use client";

/**
 * Module:   BillingSignals
 * Purpose:  The list on /admin/billing of businesses where something happened
 *           that is worth a look: orders cancelled after they were accepted,
 *           «לא הגיע» marks, what customers answered, events called off
 *           with sign-ups, a phone or an email shared with another business.
 * Touches:  GET /admin/billing/signals (read only).
 * Does NOT: decide or change anything. Every line may have a plain reason, and
 *           the lead says so. It mounts only when pricing.BILLING_NOTICES_OPEN
 *           is True (the page decides).
 * Related:  backend/app/services/billing_signals.py (what is counted);
 *           BillingStatementsAdmin.jsx (the month's work, same page).
 * History:  MEH-3180 (Sapir, 24/12/2026).
 *
 * States: loading · error with a retry · 0 / 1 / many businesses.
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { AdminBillingSignalsAdminBillingSignalsGetResponse as SignalsOut } from "@/lib/generated/api.zod";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { SkeletonRows } from "@/components/Skeleton";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import Link from "@/components/ui/Link";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import ListLoadError from "@/components/ui/ListLoadError";
import SectionHeading from "@/components/ui/SectionHeading";

/** @typedef {import("zod").infer<typeof SignalsOut>["rows"][number]} Row */

const TITLE_ID = "admin-billing-signals-title";
// One sentence each, in this order; a count of 0 is not shown.
const COUNTS = /** @type {const} */ ([
  "cancelled_orders",
  "reentered_orders",
  "high_delivery_fee",
  "no_shows",
  "contested_no_shows",
  "not_received",
  "paid_more",
  "received_though_cancelled",
]);

/** @param {{ row: Row }} props */
function BusinessSignals({ row }) {
  const t = useTranslations("admin.billing.signals");
  return (
    <Card as="li" data-testid="admin-billing-signal">
      <Heading level={3} size={4} className="break-words">
        <Link href={`/admin/producers/${row.producer_id}/edit`} className="tap-area underline">{row.name}</Link>
      </Heading>
      {row.accepted_orders > 0 && (
        <p className="mt-1 text-sm text-fg-muted">{t("accepted_orders", { count: row.accepted_orders })}</p>
      )}
      <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-text">
        {COUNTS.filter((key) => row[key] > 0).map((key) => (
          <li key={key}>{t(`line.${key}`, { count: row[key] })}</li>
        ))}
        {row.called_off_items > 0 && (
          <li>{t("line.called_off_items", { count: row.called_off_items, sign_ups: row.called_off_sign_ups })}</li>
        )}
        {row.shares_contact_with.length > 0 && (
          <li className="break-words">{t("line.shares_contact", { names: row.shares_contact_with.join(", ") })}</li>
        )}
      </ul>
    </Card>
  );
}

export default function BillingSignals() {
  const t = useTranslations("admin.billing.signals");
  const tCommon = useTranslations("a11y");
  const [round, setRound] = useState(0);
  const { data, error } = useKeyedRead(String(round), () =>
    api.get("/admin/billing/signals").then((r) => SignalsOut.parse(r.data)),
  );
  return (
    <section className="mt-8" aria-labelledby={TITLE_ID} data-testid="admin-billing-signals">
      <SectionHeading id={TITLE_ID} size="tool" className="mb-1">{t("title")}</SectionHeading>
      {error && (
        <ListLoadError message={t("load_error")} onRetry={() => setRound((n) => n + 1)} testId="admin-billing-signals-error" />
      )}
      {!error && !data && <SkeletonRows count={1} rowClassName="" label={tCommon("loading")} />}
      {!error && data && (
        <>
          <p className="mb-3 text-sm text-fg-muted">
            {data.rows.length === 0 ? t("empty", { days: data.days }) : t("lead", { days: data.days })}
          </p>
          {data.rows.length > 0 && (
            <AdminPagedList rows={data.rows}>
              {(shown) => (
                <ul className="space-y-3">
                  {shown.map((/** @type {Row} */ row) => <BusinessSignals key={row.producer_id} row={row} />)}
                </ul>
              )}
            </AdminPagedList>
          )}
        </>
      )}
    </section>
  );
}
