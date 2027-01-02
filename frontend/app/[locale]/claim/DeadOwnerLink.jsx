// @ts-check
/**
 * Module:   DeadOwnerLink
 * Purpose:  The one page for an owner link that stopped working, whichever
 *           kind it was (MEH-4821): ask for a new link, or write to us.
 * Touches:  POST /producer-claim/new-link-request, which tells the admin. The
 *           answer is the same for a link we know and one we don't.
 * Does NOT: show or send a link, or say why this one is dead.
 * Related:  ./ClaimClient.jsx · ../owner-invite/OwnerInviteClient.jsx.
 * History:  MEH-3122 (the request, inside ClaimClient). MEH-4821 (shared).
 *
 * `token` is the link the server refused, or null when the page was opened
 * with no link at all: then there is nothing to ask for.
 * @param {{ token?: string | null, testid: string }} props
 */
"use client";

import { useState } from "react";
import { LinkBreak } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import StatusPage from "@/components/StatusPage";
import { useContactUs } from "@/components/ContactUsLink";
import InlineMessage from "@/components/ui/InlineMessage";

export default function DeadOwnerLink({ token = null, testid }) {
  const t = useTranslations("claim");
  const tErr = useTranslations("error");
  const [request, setRequest] = useState("idle"); // idle | sending | sent | failed

  const contact = useContactUs("business");
  const canAsk = Boolean(token) && request !== "sent";
  const askForNewLink = async () => {
    if (request === "sending") return;
    setRequest("sending");
    try {
      await api.post("/producer-claim/new-link-request", { token });
      setRequest("sent");
    } catch {
      setRequest("failed");
    }
  };
  return (
    <StatusPage
      testid={testid}
      icon={LinkBreak}
      title={t("invalid.title")}
      primary={
        canAsk
          ? { label: t("invalid.new_link"), onClick: askForNewLink, testid: "claim-new-link" }
          : contact
      }
      exit={canAsk ? contact : null}
    >
      {request === "sent" && (
        <p className="mt-4 text-lg font-medium text-text" role="status" data-testid="claim-new-link-sent">
          {t("invalid.new_link_sent")}
        </p>
      )}
      {request === "failed" && (
        <div className="mt-4">
          <InlineMessage data-testid="claim-new-link-error">{tErr("generic")}</InlineMessage>
        </div>
      )}
    </StatusPage>
  );
}
