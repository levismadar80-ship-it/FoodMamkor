// @ts-check
"use client";
/**
 * Module:   AdminPackagingStamps
 * Purpose:  «חותמות על אריזות מוצרים» on /admin/kashrut (MEH-4254): every
 *           product stamp waiting for review, with its photo, the body's name
 *           as the business typed it (editable, to match the print), and
 *           approve / reject. Approval is what puts «על האריזה: בהשגחת X» on
 *           the business page.
 * Does NOT: touch the business's kashrut badge (the requests above it on the
 *           same page, ADR-022), or read the photo with AI (MEH-4238).
 * Related:  backend/app/routers/admin_product_stamps.py ·
 *           app/[locale]/admin/kashrut/page.js (mount).
 * History:  MEH-4254 (creation).
 */

import { serverTextLimit } from "@/lib/server-text-limit";
import { useEffect, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { AdminPagedList } from "@/components/admin/AdminPaged";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { PendingProductStampsSchema } from "@/lib/api-responses-admin";
import ListLoadError from "@/components/ui/ListLoadError";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import Heading from "@/components/ui/Heading";
import Input from "@/components/ui/Input";
import SHARED from "@/lib/server-form-constants.json";
import { optimizeCloudinary } from "@/lib/cloudinary"; // MEH-4190

/** @typedef {{ product_id: string, product_name: string, producer_id: string, producer_name: string, supervisor: string, stamp_url: string }} StampRow */

/** @param {{ onAnswered?: () => void }} props `onAnswered`: the read came back, with rows or with an error. */
export default function AdminPackagingStamps({ onAnswered }) {
  const t = useTranslations("admin.kashrut.stamps");
  const [rows, setRows] = useState(/** @type {StampRow[] | null} */ (null));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .get("/admin/product-stamps")
      .then((r) => {
        const parsed = PendingProductStampsSchema.safeParse(r.data);
        if (!parsed.success) throw parsed.error;
        if (alive) setRows(parsed.data);
      })
      .catch(() => {
        if (alive) setFailed(true);
      })
      .finally(() => {
        if (alive) onAnswered?.();
      });
    return () => {
      alive = false;
    };
  }, [attempt, onAnswered]);

  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  /** @param {string} id */
  const drop = (id) => setRows((rs) => (rs || []).filter((r) => r.product_id !== id));

  return (
    <section className="mb-6 rounded-md border border-border p-4" data-testid="admin-product-stamps">
      <Heading level={2} size={4}>{t("title")}</Heading>
      <p className="text-xs text-fg-muted mt-0.5 mb-3">{t("subtitle")}</p>
      {failed && <ListLoadError inline message={t("load_error")} onRetry={retry} testId="product-stamps-load-error" />}
      {rows && rows.length === 0 && <p className="text-sm text-fg-muted">{t("empty")}</p>}
      {rows && rows.length > 0 && (
        <AdminPagedList rows={rows}>
          {(shown) => (
            <ul className="divide-y divide-border border-y border-border">
              {shown.map((row) => (
                <StampItem key={row.product_id} row={row} onDone={() => drop(row.product_id)} t={t} />
              ))}
            </ul>
          )}
        </AdminPagedList>
      )}
    </section>
  );
}

/** @param {{ row: StampRow, onDone: () => void, t: (k: string) => string }} props */
function StampItem({ row, onDone, t }) {
  const tCommon = useTranslations("admin.common");
  const tFacts = useTranslations("producer.detail.sections.products.facts");
  const [name, setName] = useState(row.supervisor);
  const [busy, setBusy] = useState(false);

  /** @param {"approve" | "reject"} action */
  const decide = async (action) => {
    setBusy(true);
    try {
      const body = { supervisor: name.trim(), stamp_url: row.stamp_url, product_name: row.product_name }; // approve what was seen (409 if changed)
      if (action === "approve") await api.post(`/admin/product-stamps/${row.product_id}/approve`, body);
      else await api.post(`/admin/product-stamps/${row.product_id}/reject`);
      showToast.success(t(action === "approve" ? "approved_toast" : "rejected_toast"));
      onDone();
    } catch (err) {
      showToast.error(detailToMessage(err?.response?.data?.detail) || tCommon("error_generic"));
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-start" data-testid="admin-product-stamp-row">
      <div className="relative aspect-square w-40 max-w-full shrink-0 overflow-hidden rounded-sm border border-border">
        <Image src={optimizeCloudinary(row.stamp_url, { width: 320 })} alt={tFacts("packaging_stamp_photo_alt")} fill className="object-contain" sizes="160px" />
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm text-text">
          <span className="font-medium">{row.product_name}</span>
          <span className="text-fg-muted"> · {row.producer_name}</span>
        </p>
        <Input id={`stamp-${row.product_id}`} size="sm" label={t("name_label")} value={name} {...serverTextLimit(SHARED.field_max.ProductCreate.packaging_supervisor)} onChange={(e) => setName(e.target.value)} />
        <ActionRow>
          <Button size="sm" onClick={() => decide("approve")} busy={busy} disabled={!name.trim()} data-testid="admin-product-stamp-approve">
            {tCommon("approve")}
          </Button>
          <Button size="sm" variant="outlined" onClick={() => decide("reject")} busy={busy} data-testid="admin-product-stamp-reject">
            {tCommon("reject")}
          </Button>
        </ActionRow>
      </div>
    </li>
  );
}
