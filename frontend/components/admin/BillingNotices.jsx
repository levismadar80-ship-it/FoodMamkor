// @ts-check
"use client";

/**
 * Module:   BillingNotices
 * Purpose:  The list on /admin/billing of every live business and its written
 *           notice of business terms §4: a button that sends it, what was
 *           already sent, and whether the email did not arrive.
 * Touches:  GET /admin/billing/notices; sending is BillingNoticeAction's.
 * Does NOT: decide who can be told or what counts as not arrived. It mounts
 *           only when pricing.BILLING_NOTICES_OPEN is True (the page decides).
 * Related:  backend/app/services/billing_notice_reach.py (the list and its order).
 * History:  MEH-3180 (creation: the button was only next to businesses with a
 *           booking this month, 29/12/2026).
 *
 * States: loading · error with a retry · 0 / 1 / many businesses.
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { AdminBillingNoticesAdminBillingNoticesGetResponse as NoticesOut } from "@/lib/generated/api.zod";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { SkeletonRows } from "@/components/Skeleton";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import BillingNoticeAction from "@/components/admin/BillingNoticeAction";
import Link from "@/components/ui/Link";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import ListLoadError from "@/components/ui/ListLoadError";
import SectionHeading from "@/components/ui/SectionHeading";

/** @typedef {import("zod").infer<typeof NoticesOut>["rows"][number]} Row */

const TITLE_ID = "admin-billing-notices-title";

/** @param {{ days: number }} props */
export default function BillingNotices({ days }) {
  const t = useTranslations("admin.billing.notice");
  const tCommon = useTranslations("a11y");
  const [round, setRound] = useState(0);
  // Kept here, not in the row: AdminPagedList unmounts a row on a page turn.
  const [sentUntil, setSentUntil] = useState(/** @type {Record<string, string>} */ ({}));
  const { data, error } = useKeyedRead(String(round), () =>
    api.get("/admin/billing/notices").then((r) => NoticesOut.parse(r.data)),
  );
  return (
    <section className="mt-8" aria-labelledby={TITLE_ID} data-testid="admin-billing-notices">
      <SectionHeading id={TITLE_ID} size="tool" className="mb-3">{t("title")}</SectionHeading>
      {error && (
        <ListLoadError message={t("load_error")} onRetry={() => setRound((n) => n + 1)} testId="admin-billing-notices-error" />
      )}
      {!error && !data && <SkeletonRows count={1} rowClassName="" label={tCommon("loading")} />}
      {!error && data?.rows.length === 0 && <p className="text-sm text-fg-muted">{t("empty")}</p>}
      {!error && data && data.rows.length > 0 && (
        <AdminPagedList rows={data.rows}>
          {(shown) => (
            <ul className="space-y-3">
              {shown.map((/** @type {Row} */ row) => (
                <Card as="li" key={row.producer_id} data-testid="admin-billing-notice-row">
                  <Heading level={3} size={4} className="break-words">
                    <Link href={`/admin/producers/${row.producer_id}/edit`} className="tap-area underline">{row.name}</Link>
                  </Heading>
                  {row.undelivered && <p className="mt-2 text-sm font-medium text-text">{t("undelivered")}</p>}
                  <BillingNoticeAction
                    producerId={row.producer_id}
                    name={row.name}
                    state={row.billing_state}
                    endsOn={sentUntil[row.producer_id] ?? row.notice_ends_on}
                    noOwner={row.no_owner}
                    days={days}
                    onSent={(endsOn) => setSentUntil((now) => ({ ...now, [row.producer_id]: endsOn }))}
                  />
                </Card>
              ))}
            </ul>
          )}
        </AdminPagedList>
      )}
    </section>
  );
}
