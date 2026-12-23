// @ts-check
"use client";

/**
 * Module:   GuestFavorites
 * Purpose:  /favorites for a visitor who is not signed in: the businesses this
 *           browser saved (lib/guest-favorites.js), and a sign-in line that
 *           says what signing in adds (MEH-4785).
 * States:   0 saved · 1 · many; a read that failed shows the businesses that
 *           did load and a retry.
 * Does NOT: offer updates (the bell needs an account) or the type chips (a
 *           guest saves businesses only).
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { HeartStraight } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import api from "@/lib/api";
import { ProducerDetailSchema } from "@/lib/schemas";
import { forgetGuestFavorites, getGuestFavoriteIds } from "@/lib/guest-favorites";
import { loginLinkBackHere } from "@/lib/safe-redirect";
import { useStoredValue } from "@/lib/use-client-store";
import Breadcrumb from "@/components/Breadcrumb";
import ProducerCard from "@/components/ProducerCard";
import { SkeletonProducerCard, SkeletonProducerGrid } from "@/components/Skeleton";
import { buttonLook } from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import InlineMessage from "@/components/ui/InlineMessage";
import PageTitle from "@/components/ui/PageTitle";
import Pressable from "@/components/ui/Pressable";

// EmptyState is not fully typed: its destructured props read as required.
const Empty = /** @type {any} */ (EmptyState);

// A string, so useStoredValue sees the same value for the same storage.
const readIds = () => getGuestFavoriteIds().join(",");

/**
 * The public page data of one saved business, as home's «נצפו לאחרונה» reads it.
 * @param {string} id @returns {Promise<any>} the business, "gone" or "failed"
 */
async function loadBusiness(id) {
  try {
    const res = await api.get(`/producers/${id}`, /** @type {any} */ ({ _noAuth: true, skipAuthRefresh: true }));
    const parsed = ProducerDetailSchema.safeParse(res.data);
    return parsed.success ? parsed.data : "failed";
  } catch (err) {
    return /** @type {any} */ (err)?.response?.status === 404 ? "gone" : "failed";
  }
}

/** @param {{ text: import("react").ReactNode }} props */
function SignInLine({ text }) {
  const t = useTranslations("modals.login_prompt");
  return (
    <div
      data-testid="guest-favorites-sign-in"
      className="mb-6 flex flex-col items-start gap-3 rounded-lg bg-green-50 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-sm text-text">{text}</p>
      <Link href={loginLinkBackHere()} className={`${buttonLook("outlined", "md")} shrink-0`}>
        {t("login_cta")}
      </Link>
    </div>
  );
}

export default function GuestFavorites() {
  const t = useTranslations("favorites");
  const tError = useTranslations("error");
  const idsKey = useStoredValue(readIds, "");
  const ids = idsKey ? idsKey.split(",") : [];
  /** @type {[Record<string, any>, Function]} */
  const [byId, setById] = useState({});
  const [attempt, setAttempt] = useState(0);

  // Only what is not on screen yet: a heart tapped here or in another tab
  // changes the ids, and the cards already loaded stay as they are.
  useEffect(() => {
    let alive = true;
    const missing = (idsKey ? idsKey.split(",") : []).filter((id) => typeof byId[id] !== "object");
    if (!missing.length) return undefined;
    // Each card shows as it arrives, in its own place: one slow read of up to
    // 30 does not hold the others.
    for (const id of missing) {
      loadBusiness(id).then((business) => {
        if (!alive) return;
        setById((/** @type {any} */ known) => ({ ...known, [id]: business }));
        if (business === "gone") forgetGuestFavorites([id]);
      });
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- byId is what this effect fills
  }, [idsKey, attempt]);

  const failed = ids.some((id) => byId[id] === "failed");
  const shown = ids.filter((id) => byId[id] === undefined || typeof byId[id] === "object");
  const businesses = shown.filter((id) => byId[id]);
  // Cards on screen stay there while a retry or another tab's save loads.
  const loading = !businesses.length && ids.some((id) => byId[id] === undefined);

  // An emptied heart takes its card, and the focused button on it, off the page.
  /** @type {import("react").RefObject<any>} */
  const page = useRef(null);
  const count = useRef(ids.length);
  useEffect(() => {
    if (ids.length < count.current && document.activeElement === document.body) {
      page.current?.focus({ preventScroll: true });
    }
    count.current = ids.length;
  }, [ids.length]);

  const retry = () => {
    setById((/** @type {any} */ known) =>
      Object.fromEntries(Object.entries(known).filter(([, b]) => b !== "failed")),
    );
    setAttempt((n) => n + 1);
  };

  return (
    <div ref={page} tabIndex={-1} className="max-w-7xl mx-auto px-4 py-8 outline-none" data-testid="guest-favorites">
      <Breadcrumb items={[{ label: t("breadcrumb_favorites") }]} className="mb-4" />
      <PageTitle kind="tool" className="mb-6">
        {t("title")}
      </PageTitle>
      <SignInLine text={ids.length ? t("guest.kept_here") : t("guest.have_account")} />
      {ids.length === 0 ? (
        <Empty
          icon={HeartStraight}
          circle
          size="lg"
          headingLevel={2}
          title={t("empty_title")}
          description={t("empty_subtitle")}
          ctaLabel={t("empty_cta")}
          ctaHref="/producers"
        />
      ) : loading ? (
        <SkeletonProducerGrid count={Math.min(ids.length, 6)} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-3 xl:grid-cols-4">
            {shown.map((id) =>
              byId[id] ? <ProducerCard key={id} producer={byId[id]} /> : <SkeletonProducerCard key={id} />,
            )}
          </div>
          {failed && (
            <div className="text-center py-12" data-testid="guest-favorites-error">
              <InlineMessage>{tError("generic")}</InlineMessage>
              <Pressable
                type="button"
                onClick={retry}
                className="mt-4 min-h-touch text-sm text-primary font-medium underline underline-offset-4 rounded focus-ring"
              >
                {tError("retry")}
              </Pressable>
            </div>
          )}
        </>
      )}
    </div>
  );
}
