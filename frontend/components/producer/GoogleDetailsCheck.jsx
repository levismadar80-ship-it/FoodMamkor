// @ts-check
"use client";

/**
 * Module:   GoogleDetailsCheck
 * Purpose:  The Google line under «שאלות שלקוחות שואלים»: whether the name,
 *           phone and website on the business's Google profile match its page
 *           here, checked by itself at most once a day per browser
 *           (Sapir 8-9/12, «בדיקות אוטומטיות»). Not linked → one line and a
 *           link to connect it.
 * Touches:  GET /producers/me/google-profile/check (live, 10/hour, one Places
 *           call); localStorage `mehamakor:google-check:<id>` holds the day
 *           and our three verdicts only (same / different / missing), never a
 *           Google value (Places terms, see routers/producer_google_profile.py).
 * Does NOT: show what Google says or compare hours — the full side-by-side is
 *           the Google tool (dashboard/google-profile/GoogleProfileCheck.jsx).
 *           A failed check (Google off, rate limit) shows only the link.
 * History:  MEH-4463 upgrades, 15/12/2026.
 */

import { useEffect, useMemo } from "react";
import { useTranslations } from "next-intl";
import { CaretLeft } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import api from "@/lib/api";
import { israelToday } from "@/lib/israel-date";
import { notifyClientStore, useStoredValue } from "@/lib/use-client-store";

const TOOL = "/producer/dashboard/google-profile";
const FIELDS = /** @type {const} */ (["name", "phone", "website"]);

/** @param {string | number} id */
export const googleCheckKey = (id) => `mehamakor:google-check:${id}`;

/**
 * @param {string} raw
 * @returns {{ day: string, verdicts: Record<string, string> } | null}
 */
function parse(raw) {
  try {
    const v = JSON.parse(raw);
    return v && typeof v.day === "string" && v.verdicts ? v : null;
  } catch {
    return null;
  }
}

/** @param {{ producer: any }} props */
export default function GoogleDetailsCheck({ producer }) {
  const t = useTranslations("dashboard.producer.questions.google");
  const tG = useTranslations("google_profile");
  const linked = Boolean(producer?.google_place_id);
  const key = googleCheckKey(producer?.id ?? "");
  const raw = useStoredValue(() => window.localStorage.getItem(key) || "", "");
  const today = israelToday();
  const saved = useMemo(() => parse(raw), [raw]);
  const fresh = saved?.day === today ? saved : null;

  // At most one Places call a day per browser; the answer lands in storage
  // and the store announces it, so nothing here sets state.
  useEffect(() => {
    if (!linked || fresh) return;
    let gone = false;
    api.get("/producers/me/google-profile/check").then(
      ({ data }) => {
        if (gone) return;
        /** @type {Record<string, string>} */
        const verdicts = {};
        for (const row of data?.rows || []) verdicts[row.field] = row.verdict;
        try {
          window.localStorage.setItem(key, JSON.stringify({ day: today, verdicts }));
        } catch {
          /* private mode: no cache, the next visit checks again */
        }
        notifyClientStore();
      },
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [linked, fresh, key, today]);

  const link = (/** @type {string} */ label) => (
    <Link
      href={TOOL}
      className="inline-flex w-fit items-center gap-1 min-h-touch text-sm text-primary font-medium focus-ring rounded"
    >
      {label}
      <CaretLeft size={14} aria-hidden="true" />
    </Link>
  );

  if (!linked) {
    return (
      <div className="mt-5" data-testid="google-details" data-state="not-linked">
        <p className="text-sm font-semibold text-text">{tG("title")}</p>
        <p className="text-xs text-fg-muted mt-1">{t("not_linked")}</p>
        {link(t("connect"))}
      </div>
    );
  }
  const off = fresh ? FIELDS.filter((f) => fresh.verdicts[f] && fresh.verdicts[f] !== "same") : [];
  return (
    <div className="mt-5" data-testid="google-details" data-state={!fresh ? "pending" : off.length ? "different" : "same"}>
      <p className="text-sm font-semibold text-text">{tG("title")}</p>
      {fresh && off.length === 0 && <p className="text-xs text-fg-muted mt-1">{t("all_same")}</p>}
      {off.length > 0 && (
        <>
          <ul className="mt-1 text-sm text-text">
            {off.map((f) => (
              <li key={f} data-testid={`google-details-${f}`}>
                {tG(`field_${f}`)}: {tG(`verdict_${fresh?.verdicts[f]}`)}
              </li>
            ))}
          </ul>
          <p className="text-xs text-fg-muted mt-1">{tG("fix_hint")}</p>
        </>
      )}
      {link(t("open_check"))}
    </div>
  );
}
