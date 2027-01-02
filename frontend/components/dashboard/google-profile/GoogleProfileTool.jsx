// @ts-check
"use client";

/**
 * Module:   GoogleProfileTool
 * Purpose:  The body of /producer/dashboard/google-profile (MEH-3641): reads
 *           whether the business is linked and whether Google can be asked,
 *           then shows the link half, the check half (linked only) and the
 *           guide.
 * Touches:  GET /producers/me/google-profile · GET /producers/me (slug and
 *           status, for the page link in the guide) · GET
 *           /producers/me/order-settings (is ordering on: the guide's order step).
 * Does NOT: call Google itself — every Google call is the server's.
 * History:  MEH-3641 (creation)
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { SITE_URL } from "@/lib/env";
import { loadSettings } from "@/lib/product-orders";
import { producerPath } from "@/lib/producer-path";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import InlineMessage from "@/components/ui/InlineMessage";
import GoogleProfileGuide from "./GoogleProfileGuide";
import GoogleProfileLink from "./GoogleProfileLink";
import GoogleProfileCheck from "./GoogleProfileCheck";
import { SkeletonRows } from "@/components/Skeleton";

/** @param {any} profile */
function pageUrlOf(profile) {
  if (profile?.status !== "approved") return null;
  const path = producerPath(profile);
  return path ? `${SITE_URL}${path}` : null;
}

export default function GoogleProfileTool() {
  const t = useTranslations("google_profile");
  const [status, setStatus] = useState(/** @type {{ available: boolean, google_place_id: string | null } | null} */ (null));
  // undefined = not known (the read failed): the guide then says nothing
  // about the link rather than «after approval» to an approved business.
  const [pageUrl, setPageUrl] = useState(/** @type {string | null | undefined} */ (undefined));
  const [takesOrders, setTakesOrders] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    api
      .get("/producers/me/google-profile")
      .then(({ data }) => alive && setStatus(data))
      .catch(() => alive && setFailed(true));
    api
      .get("/producers/me")
      .then(({ data }) => alive && setPageUrl(pageUrlOf(data)))
      .catch(() => alive && setPageUrl(undefined));
    // Unknown counts as off: the order step is an extra, not worth an error.
    loadSettings()
      .then((settings) => alive && setTakesOrders(Boolean(settings?.enabled)))
      .catch(() => alive && setTakesOrders(false));
    return () => {
      alive = false;
    };
  }, [attempt]);

  const guide = <GoogleProfileGuide pageUrl={pageUrl} takesOrders={takesOrders} />;
  if (failed) {
    return (
      <div className="space-y-6">
        <div data-testid="google-profile-load-error" className="space-y-3">
          <InlineMessage tone="error" variant="box" className="rounded-md px-4 py-3">{t("load_error")}</InlineMessage>
          <Button size="sm" onClick={() => {
            // Reset here, not in the effect: a synchronous set in an effect re-renders twice (react-hooks/set-state-in-effect).
            setFailed(false);
            setAttempt((n) => n + 1);
          }}>{t("retry")}</Button>
        </div>
        {guide}
      </div>
    );
  }
  if (!status) return <SkeletonRows count={2} lines={3} rowClassName={`${surfaceLook("white", "card")} p-5`} className="space-y-6" label={t("loading")} />;

  const linked = Boolean(status.google_place_id);
  return (
    <div className="space-y-6">
      {status.available ? (
        <GoogleProfileLink linked={linked} onChange={(id) => setStatus({ ...status, google_place_id: id })} />
      ) : (
        <InlineMessage tone="info" variant="box" className="rounded-md px-4 py-3" data-testid="google-profile-unavailable">{t("unavailable")}</InlineMessage>
      )}
      {status.available && status.google_place_id && <GoogleProfileCheck placeId={status.google_place_id} />}
      {guide}
    </div>
  );
}
