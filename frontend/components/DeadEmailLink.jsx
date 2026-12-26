// @ts-check
"use client";

/**
 * Module:   DeadEmailLink
 * Purpose:  The page for a link from an email that the server does not accept:
 *           what may have happened, and a way to write to us.
 * Does NOT: ask for a new link. A page that can say what to do instead
 *           (staff invite, holiday hours, claim) uses StatusPage itself.
 * Used by:  EmailLinkUnsubscribe, EmailLinkConfirm, HostConfirmClient,
 *           CancelRegistrationClient
 * Related:  components/StatusPage.jsx, __tests__/DeadLinkWording.test.js
 * History:  MEH-4467 (24/12/2026: these pages said «write to us» with no way to)
 */
import { useTranslations } from "next-intl";
import { LinkBreak } from "@phosphor-icons/react/dist/ssr";
import StatusPage from "@/components/StatusPage";

/** @param {{ title: import("react").ReactNode, home: string, testid?: string }} props */
export default function DeadEmailLink({ title, home, testid }) {
  const t = useTranslations("error");
  const tFooter = useTranslations("nav.footer");
  return (
    <StatusPage
      icon={LinkBreak}
      title={title}
      body={t("dead_link_body")}
      primary={{ href: "/contact", label: tFooter("contact") }}
      secondary={{ href: "/", label: home }}
      testid={testid}
    />
  );
}
