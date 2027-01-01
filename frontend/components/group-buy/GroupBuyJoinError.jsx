// @ts-check
"use client";

/**
 * Module:   GroupBuyJoinError
 * Purpose:  Why joining a group buy failed, with the way out the text names:
 *           resend the email check, or write to us after a no-show block.
 * Does NOT: word the error; the server's code picks the text (error.api.*).
 * Related:  rescue/RescueErrorLine.jsx (the same for a surprise bag)
 * History:  MEH-4467 (moved out of GroupBuyDetailClient, with the contact link)
 */

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { isUnverifiedEmailError } from "@/lib/errors";
import InlineMessage from "@/components/ui/InlineMessage";
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";

const NO_SHOW_BLOCK = "group_buy_join_blocked_no_shows";

/** @typedef {"unverified" | "blocked" | null} JoinErrorKind */

/** @param {any} err @returns {JoinErrorKind} */
export function joinErrorKind(err) {
  if (isUnverifiedEmailError(err)) return "unverified";
  return err?.response?.data?.detail?.code === NO_SHOW_BLOCK ? "blocked" : null;
}

/** @param {{ text: string, kind: JoinErrorKind }} props */
export default function GroupBuyJoinError({ text, kind }) {
  const tContact = useTranslations("errors.boundary");
  if (!text) return null;
  if (kind === "unverified") return <UnverifiedEmailNotice text={text} />;
  return (
    <InlineMessage data-testid="group-buy-join-error">
      {text}
      {kind === "blocked" && (
        <>
          {" "}
          <Link href="/contact" className="tap-area font-semibold text-link focus-ring" data-testid="group-buy-blocked-contact">
            {tContact("contact_link")}
          </Link>
        </>
      )}
    </InlineMessage>
  );
}
