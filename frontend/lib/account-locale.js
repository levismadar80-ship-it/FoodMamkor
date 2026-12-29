// @ts-check
"use client";

/**
 * Module:   account-locale
 * Purpose:  Keeps on the account the language of the site its owner uses, for
 *           the emails that come later with no page of hers to read it from (a
 *           product is back, an order time freed up, a cart).
 * Does NOT: ask her, or say that it failed: the next load of her account tries again.
 *           DO NOT send it to a server whose account has no `locale` field: on
 *           a release this page can be live before the new server.
 * Related:  lib/buyer-locale.js pageLocale, lib/auth-context.js (the caller),
 *           backend/app/routers/users_me.py keep_site_language
 * History:  MEH-4467 (creation)
 */
import { useEffect, useRef } from "react";
import api from "@/lib/api";
import { routing } from "@/i18n/routing";
import { pageLocale } from "@/lib/buyer-locale";

/**
 * Sends the page's language when it is not the one the account holds. The whole
 * layout mounts again when the language changes, so the account is enough here.
 * @param {{ id?: string, locale?: string | null } | null | undefined} user
 */
export function useAccountLocale(user) {
  const sent = useRef("");
  useEffect(() => {
    if (!user) sent.current = "";
    if (!user || user.locale === undefined) return;
    const locale = pageLocale();
    const key = `${user.id}:${locale}`;
    if ((user.locale ?? routing.defaultLocale) === locale || sent.current === key) return;
    sent.current = key;
    api.put("/users/me/locale", null, { params: { locale } }).catch(() => {
      sent.current = "";
    });
  }, [user]);
}
