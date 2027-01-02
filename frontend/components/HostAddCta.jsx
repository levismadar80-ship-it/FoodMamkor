// @ts-check
"use client";

/**
 * Module:   HostAddCta
 * Purpose:  The «הוסיפו חוויה / אירוע» call to action on a public list. A
 *           business owner goes straight to the dashboard form; anyone else
 *           gets a short dialog that sends her to business sign-up (and, when
 *           signed out, to sign-in with a return to the form).
 * Does NOT: hold the form (the dashboard page does — it is long, needs an
 *           approved business and would be lost on a stray close), or gate
 *           anything: the dashboard layout and the API stay the authority.
 * Related:  components/BusinessCtaLink.jsx (same role split for /join);
 *           app/[locale]/producer/dashboard/DashboardLayoutClient.jsx:225
 *           (401 → /login) and :243 (403 → «אין גישה») — the two dead ends a
 *           visitor used to hit from this link.
 * History:  MEH-3969 (creation — the three add links on /events and
 *           /experiences pointed every visitor at the dashboard).
 *           22/12/2026 (Sapir): `guestHref` — /group-buys sends everyone who
 *           is not an owner to its «how it works» guide, a page, not the
 *           dialog (a group buy needs an approved business; the guide says
 *           how to get there).
 */

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useAuth } from "@/lib/auth-context";
import { loginLinkFor } from "@/lib/safe-redirect";
import Button, { buttonLook } from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import WindowHead from "@/components/ui/WindowHead";
import JoinLink from "@/components/join/JoinLink"; // MEH-4467
import { localePrefix } from "@/i18n/languages";

/**
 * Who gets no add button. An admin works from a separate account
 * (BusinessCtaLink). A market organizer is a «producer» too, but the server
 * refuses its group buy (group_buy_organizer_not_allowed).
 * @param {any} user @param {boolean} businessOnly
 */
const cannotAdd = (user, businessOnly) =>
  user?.role === "admin" || (businessOnly && user?.producer_kind === "organizer");

/**
 * @param {{
 *   href: string,
 *   kind?: "experiences" | "events",
 *   guestHref?: string,
 *   variant?: string,
 *   size?: string,
 *   className?: string,
 *   leadingIcon?: any,
 *   testId?: string,
 *   children?: any,
 * }} props
 */
export default function HostAddCta({ href, kind = "events", guestHref, variant = "primary", size = "md", className = "", leadingIcon, testId, children }) {
  const { user, loading } = useAuth();
  const [open, setOpen] = useState(false);

  if (!loading && cannotAdd(user, Boolean(guestHref))) return null;

  // A business owner goes straight to the form, as before. While the session
  // is still resolving the dialog button renders (review of MEH-3969): a guest
  // who taps in that window must not be sent to the old /login dead end, and
  // the dialog only opens on a tap, by when an owner has swapped to the link.
  if (!loading && user?.role === "producer") {
    return (
      <Link href={href} data-testid={testId} className={`${buttonLook(variant, size)} ${className}`.trim()}>
        {leadingIcon}
        {children}
      </Link>
    );
  }

  // A guest, a customer, or anyone while the session resolves: with a
  // guestHref, a plain link to that page instead of the dialog.
  if (guestHref) {
    return (
      <Link href={guestHref} data-testid={testId} className={`${buttonLook(variant, size)} ${className}`.trim()}>
        {leadingIcon}
        {children}
      </Link>
    );
  }

  return (
    <>
      <Button
        variant={variant}
        size={size}
        className={className}
        leadingIcon={leadingIcon}
        data-testid={testId}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {children}
      </Button>
      {open && <HostGateDialog href={href} kind={kind} signedIn={!!user} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The end of a list, for whoever runs a business: one line and one button, the same on every list.
 * Not drawn for whoever gets no button (`businessOnly`: a market organizer too).
 * @param {{ testId: string, businessOnly?: boolean, children: import("react").ReactNode }} props */
export function HostAddFooter({ testId, businessOnly = false, children }) {
  const t = useTranslations("account.sheet");
  const { user, loading } = useAuth();
  if (!loading && cannotAdd(user, businessOnly)) return null;
  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 pb-4" data-testid={testId}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border py-4">
        <p className="font-medium text-text">{t("biz_cta")}</p>
        {children}
      </div>
    </div>
  );
}

/**
 * @param {{ href: string, kind: "experiences" | "events", signedIn: boolean, onClose: () => void }} props
 */
function HostGateDialog({ href, kind, signedIn, onClose }) {
  const t = useTranslations("events.list.host_gate");
  // Shared keys, not copies (messages-hygiene): the X and the sign-up label
  // the dashboard's «אין גישה» state already uses for the same move.
  const tCommon = useTranslations("common.aria");
  const tDenied = useTranslations("errors.access_denied.producer");
  const locale = useLocale();
  const titleId = useId();
  return (
    <Dialog mobileSheet labelledBy={titleId} onClose={onClose} testId="host-gate" size="sm" className="relative">
      <WindowHead centered id={titleId} title={kind === "experiences" ? t("title_experiences") : t("title_events")} onClose={onClose} closeLabel={tCommon("close")} autofocusClose>
        {t("body")}
      </WindowHead>
      <JoinLink href="/register/producer" placement="host-gate" data-testid="host-gate-register" className={`${buttonLook("primary", "md")} mt-5 w-full`}>
        {tDenied("cta")}
      </JoinLink>
      {!signedIn && (
        <Link
          href={loginLinkFor(href, localePrefix(locale))}
          data-testid="host-gate-login"
          className="mt-2 flex min-h-touch w-full items-center justify-center text-sm font-medium text-primary text-link"
        >
          {t("login")}
        </Link>
      )}
    </Dialog>
  );
}
