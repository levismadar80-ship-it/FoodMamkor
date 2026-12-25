// @ts-check
"use client";

/**
 * Module:   BlockedAccountMessage
 * Purpose:  What signing in says to a blocked account, with the way to reach
 *           us (MEH-4467). The server's bare «המשתמש חסום» led nowhere.
 * Does NOT: decide who is blocked: isBlockedAccountError (lib/errors.js) does.
 * Related:  app/[locale]/login/LoginClient.jsx · app/[locale]/register/RegisterClient.jsx
 */
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function BlockedAccountMessage() {
  const t = useTranslations("auth.login");
  return t.rich("blocked", {
    contact: (chunks) => (
      <Link href="/contact" className="underline underline-offset-[5px]" data-testid="blocked-account-contact">
        {chunks}
      </Link>
    ),
  });
}
