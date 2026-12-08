// @ts-check
"use client";

/**
 * Module:   AdminCatalogPlatform
 * Purpose:  One line above the catalog import on the admin edit page: which
 *           platform the business's catalog lives on, read from its website
 *           link, and which import path fits it (ADR-044 phase 1).
 * Touches:  GET /admin/producers/{id}/catalog-platform (admin_product_import.py).
 * Does NOT: fetch the business's site (the server reads the link only), or
 *           start an import (AdminProductImport.jsx does). On a failed read it
 *           renders nothing: the line is a hint, never a blocker.
 * History:  MEH-4415 (creation, 08/12/2026).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { AdminCatalogPlatformAdminProducersProducerIdCatalogPlatformGetResponse as PlatformSchema } from "@/lib/generated/api.zod";

/** @param {{ producerId: string }} props */
export default function AdminCatalogPlatform({ producerId }) {
  const t = useTranslations("admin.producers.catalog_platform");
  const [data, setData] = useState(/** @type {{ platform: string, import_path: string } | null} */ (null));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .get(`/admin/producers/${producerId}/catalog-platform`)
      .then((r) => {
        if (!live) return;
        const parsed = PlatformSchema.safeParse(r.data); // rule 19
        if (parsed.success) setData(parsed.data);
        else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [producerId]);

  if (failed) return null;
  // MEH-3872: the line's place is held while it loads.
  return (
    <p className="min-h-5 text-sm text-muted" data-testid="admin-catalog-platform">
      {data
        ? t("line", {
            platform: t(`platform.${data.platform}`),
            path: t(`path.${data.import_path}`),
          })
        : null}
    </p>
  );
}
