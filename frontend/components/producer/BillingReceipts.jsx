// @ts-check
"use client";

/**
 * Module:   BillingReceipts
 * Purpose:  The receipts Mehamakor issued to the business, each with a link
 *           to the document. MEH-3180.
 * Touches:  GET /producers/me/billing/receipts.
 * Does NOT: hold the document: the link opens it at the receipts provider.
 *           Does NOT ask on whose name it is (BillingReceiptDetails.jsx).
 * Related:  backend/app/services/billing_receipts.py; BillingStatements.jsx;
 *           app/[locale]/producer/dashboard/billing/page.js.
 * History:  MEH-3180 (creation, 2026-12-25).
 *
 * States: loading · none → nothing on the page · error with a retry · one · many.
 */

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DownloadSimple } from "@phosphor-icons/react";

import api from "@/lib/api";
import { MyBillingReceiptsProducersMeBillingReceiptsGetResponse as ListOut } from "@/lib/generated/api.zod";
import { formatDate, monthName } from "@/lib/format-date";
import { formatAgorot } from "@/lib/money";
import { useKeyedRead, useOnRead } from "@/lib/use-keyed-read";
import { SkeletonRows } from "@/components/Skeleton";
import ExternalLink from "@/components/ui/ExternalLink";
import Box from "@/components/ui/Box";
import ListLoadError from "@/components/ui/ListLoadError";
import SectionHeading from "@/components/ui/SectionHeading";

/** @param {{ onRead?: () => void }} props onRead: the list, or its failure, has arrived */
export default function BillingReceipts({ onRead }) {
  const t = useTranslations("dashboard.producer.billing.issued");
  const tDash = useTranslations("dashboard.producer");
  const locale = useLocale();
  const titleId = useId();
  const [attempt, setAttempt] = useState(0);
  const read = useKeyedRead(`${attempt}`, () => api.get("/producers/me/billing/receipts").then((r) => ListOut.parse(r.data)));
  useOnRead(read.loading, onRead);
  if (read.error) return <ListLoadError message={t("load_error")} onRetry={() => setAttempt((n) => n + 1)} testId="billing-receipts-error" className="mt-8" />;
  if (!read.data) return <div className="mt-8"><SkeletonRows lines={2} label={tDash("loading_data")} testId="billing-receipts-loading" /></div>;
  if (read.data.length === 0) return null;
  return (
    <section className="mt-8" aria-labelledby={titleId} data-testid="billing-receipts-list">
      <SectionHeading id={titleId} size="tool" className="mb-3">{t("title")}</SectionHeading>
      <Box as="ul" tone="white" corner="card" className="divide-y divide-border-subtle px-4">
        {read.data.map((receipt) => {
          const name = t(receipt.kind, { number: receipt.number });
          const date = formatDate(receipt.issued_on, locale);
          return (
            <li key={receipt.id} className="pb-1 pt-3 text-sm" data-testid="billing-receipt">
              <div className="flex items-baseline justify-between gap-4 text-text">
                <span className="min-w-0 break-words font-medium">{name}</span>
                <span className="numeric shrink-0">{formatAgorot(receipt.amount_agorot)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <p className="min-w-0 text-fg-muted">
                  {receipt.month ? t("line", { date, month: monthName(receipt.month, locale) }) : date}
                </p>
                <ExternalLink href={receipt.document_url} newTab className="inline-flex min-h-touch shrink-0 items-center gap-2 text-primary text-link">
                  <DownloadSimple size={16} aria-hidden="true" />
                  {t("open")}
                  <span className="sr-only">{`, ${name}`}</span>
                </ExternalLink>
              </div>
            </li>
          );
        })}
      </Box>
    </section>
  );
}
