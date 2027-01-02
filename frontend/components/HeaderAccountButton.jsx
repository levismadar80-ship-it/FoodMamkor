// @ts-check
"use client";

/**
 * Module:   HeaderAccountButton
 * Purpose:  The account in the phone header of the owner dashboard and the
 *           admin (MEH-4821). Neither has the bottom bar, so the account was
 *           out of reach there, while the header held a shopper's cart. Opens
 *           the same AccountSheet as the bar's account tab.
 * Does NOT: decide where it shows (Header.jsx does), and does not replace the
 *           sign-out rows those two areas have at the end of their home.
 * Related:  components/BottomNav.jsx (the same sheet on every other page).
 * History:  MEH-4821 (creation).
 */

import { useCallback, useId, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import AccountSheet from "@/components/AccountSheetLazy";
import Avatar from "@/components/ui/Avatar";
import Pressable from "@/components/ui/Pressable";

/**
 * @param {{ user: { name: string, avatar_url?: string | null } & Record<string, any>, logout: () => void }} props
 */
export default function HeaderAccountButton({ user, logout }) {
  const t = useTranslations();
  const [open, setOpen] = useState(false);
  const nameId = useId();
  // Stable, so the sheet's focus effect runs only when it opens or closes.
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      {/* Masked text, not an aria-label: see Header.jsx UserMenu (MEH-4467). */}
      <span id={nameId} hidden data-clarity-mask="true">{t("account.menu.aria", { name: user.name })}</span>
      <Pressable
        type="button"
        onClick={() => setOpen((shown) => !shown)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={nameId}
        data-testid="header-account-button"
        className="flex size-touch shrink-0 items-center justify-center rounded-full focus-ring md:hidden"
      >
        <Avatar src={user.avatar_url} name={user.name} size={32} decorative />
      </Pressable>
      {/* In the body: the sticky header is a layer of its own below the cookie
          banner, which would cover the sheet's last rows, sign-out among them. */}
      {open && createPortal(<AccountSheet open onClose={close} user={user} logout={logout} />, document.body)}
    </>
  );
}

/**
 * The phone's account button in the owner dashboard and the admin (MEH-4821).
 * @param {{ user: any, authLoading: boolean, logout: () => void }} props
 */
export function WorkAreaAccount({ user, authLoading, logout }) {
  if (user) return <HeaderAccountButton user={user} logout={logout} />;
  if (!authLoading) return null;
  // Its place while /auth/me answers, so the search beside it does not shrink.
  return <span aria-hidden="true" data-testid="header-account-slot" className="size-touch shrink-0 md:hidden" />;
}
