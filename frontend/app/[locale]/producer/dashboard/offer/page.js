// @ts-check
"use client";

/**
 * Module:   producer/dashboard/offer/page
 * Purpose:  «עדכונים והטבות» — the updates a business writes on its page
 *           (PostsCard, MEH-4569) on top, and its one offer to customers
 *           (OffersCard) below, on a page of its own reached from «כלים» ›
 *           «מבצעים והטבות», beside the punch card.
 * Touches:  GET /producers/me (the profile the cards read); OffersCard
 *           saves `active_offer` on PUT /producers/me; PostsCard reads and
 *           writes /producers/me/posts itself.
 * Does NOT: own the form — that is edit/cards/OffersCard.jsx, unchanged and
 *           still exported from edit/cards.jsx. Render the public badge
 *           (components/OfferBadge.jsx).
 * Related:  tools/page.js (the tile that links here); lib/business-features.js
 *           (`offer` → dashboard.home "tools").
 * History:  MEH-3785 (moved out of עריכה › מוצרים ומחירים; Shopify keeps
 *           discounts in their own admin section, apart from products; the
 *           unsaved-edit guard came with it, hooks/useUnsavedGuard.js) ·
 *           MEH-4569 (one entry for updates and the offer, like Google
 *           Business Profile's one «Add update» button with Update/Offer
 *           types; the data stays in two tables because only the offer shows
 *           on cards and the map).
 */

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { useAuth } from "@/lib/auth-context";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import { OffersCard } from "../edit/cards/OffersCard";
import { PostsCard } from "./PostsCard";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import DashboardPage from "@/components/ui/DashboardPage";
import { SkeletonRows } from "@/components/Skeleton";
import { discountSharePage } from "@/lib/discount-share";

/** The owner profile, with a retry. `null` while loading. */
function useProfile() {
  const { user, loading: authLoading } = useAuth();
  const [attempt, setAttempt] = useState(0);
  // Keyed on the attempt, so a retry starts without the old error
  // (lib/use-keyed-read.js).
  const read = useKeyedRead(
    !authLoading && user?.role === "producer" ? `${user.id}|${attempt}` : null,
    () => api.get("/producers/me").then((r) => r.data),
  );
  return {
    user,
    authLoading,
    profile: /** @type {any} */ (read.data),
    setProfile: read.setData,
    error: Boolean(read.error),
    retry: () => setAttempt((n) => n + 1),
  };
}

export default function ProducerDashboardOfferPage() {
  const router = useRouter();
  const t = useTranslations("dashboard.producer");
  const tOffer = useTranslations("producer.offer");
  const tPosts = useTranslations("producer.posts");
  const tEvents = useTranslations("dashboard.producer.manage_events");
  const { user, authLoading, profile, setProfile, error, retry } = useProfile();

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") router.push("/login");
  }, [user, authLoading, router]);
  // An organizer never had an offer card (no products group, ADR-036).
  useEffect(() => {
    if (profile?.kind === "organizer") router.replace("/producer/dashboard/tools");
  }, [profile, router]);

  // The card reports an unsaved edit; leaving with one asks first, as the
  // edit tab did when the card lived there (MEH-1100, review of MEH-3785).
  // MEH-4569: two cards now, so the guard holds while either is dirty.
  const [dirtyKeys, setDirtyKeys] = useState(/** @type {Record<string, boolean>} */ ({}));
  const reportDirty = useCallback(
    (/** @type {string} */ key, /** @type {boolean} */ isDirty) =>
      setDirtyKeys((prev) => (Boolean(prev[key]) === isDirty ? prev : { ...prev, [key]: isDirty })),
    [],
  );
  useUnsavedGuard(Object.values(dirtyKeys).some(Boolean), t("unsaved_guard.confirm"));

  if (authLoading || !user || user.role !== "producer") return null;

  return (
    <DashboardPage template="settings" data-testid="offer-page" back={{ href: "/producer/dashboard/tools", label: tEvents("back_to_tools") }} title={tPosts("page_title")}>
      {error && (
        <Card padding="lg" role="alert" data-testid="offer-page-error" className="text-center">
          <p className="text-fg-muted mb-3">{t("section_errors.profile")}</p>
          <Button variant="primary" size="sm" onClick={retry}>
            {t("section_errors.retry_cta")}
          </Button>
        </Card>
      )}
      {!error && !profile && <SkeletonRows count={2} lines={4} rowClassName={`${surfaceLook("white", "card")} p-5`} className="space-y-4" label={t("loading_data")} />}
      {profile && profile.kind !== "organizer" && (
        <Card padding="lg" className="mb-4">
          <PostsCard
            approved={profile.status === "approved"}
            reportDirty={reportDirty}
            sharePage={discountSharePage(profile)}
            takesOrders={Boolean(profile.takes_site_orders)}
          />
        </Card>
      )}
      {profile && profile.kind !== "organizer" && (
        <Card padding="lg">
          <Heading level={2} size={3} className="mb-3">{tOffer("card_title")}</Heading>
          <OffersCard
            profile={profile}
            onSave={(patch) => setProfile((p) => (p ? { ...p, ...patch } : p))}
            reportDirty={/** @type {any} */ (reportDirty)}
          />
          {/* Both are called «מבצע» by owners: this card is the whole-order offer, the product form holds a product's own discount. */}
          <p className="text-sm text-fg-muted mt-4">
            {tOffer("product_discount")}{" "}
            <Link href="/producer/dashboard/edit#products" className="inline-flex min-h-11 items-center text-primary font-semibold text-link">
              {tOffer("product_discount_cta")}
            </Link>
          </p>
        </Card>
      )}
    </DashboardPage>
  );
}
