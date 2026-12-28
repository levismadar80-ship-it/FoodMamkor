// @ts-check
"use client";

import { LinkBreak } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import StatusPage from "@/components/StatusPage";
import api from "@/lib/api";
import useEmailLinkAction from "@/hooks/useEmailLinkAction"; // MEH-4568: shared with holiday-hours

/**
 * Page freshness: the owner confirms her page is still correct.
 *
 * Unlike the weekly unsubscribe page this does NOT post on mount: some mail
 * scanners render pages with JavaScript, and a confirmation nobody pressed
 * would hide exactly the stale page this exists to find. She presses the
 * button. States: ask · sending · done · dead (no token, 404/422) · retry.
 *
 * The token is dropped from the address bar once read (kept in state).
 *
 * `children` is what her shop shows now (ShopFacts, MEH-4467); with it the
 * line under the question says so, without it the line names what to check.
 *
 * @param {{ token: string, children?: import("react").ReactNode }} props
 */
export default function ConfirmClient({ token, children = null }) {
  const t = useTranslations("page_freshness");
  const tErr = useTranslations("error");
  const tShop = useTranslations("claim.has_business");
  const { status, send } = useEmailLinkAction(() => api.post("/page-freshness/confirm", { token }), Boolean(token));

  const update = { href: "/producer/dashboard", label: t("cta_update"), testid: "freshness-update" };

  if (status === "done") {
    return <StatusPage icon="seed" title={t("done_title")} primary={{ href: "/producer/dashboard", label: tShop("dashboard") }} testid="freshness-done" />;
  }
  if (status === "dead") {
    return (
      <StatusPage icon={LinkBreak} title={t("dead_title")} body={t("dead_body")} primary={update} testid="freshness-dead" />
    );
  }
  if (status === "retry") {
    return (
      <StatusPage
        icon={LinkBreak}
        title={tErr("generic")}
        primary={{ label: tErr("retry"), onClick: send, testid: "freshness-retry" }}
        secondary={update}
      />
    );
  }
  return (
    <StatusPage
      icon="seed"
      title={t("ask_title")}
      body={children ? t("ask_shown") : t("ask_body")}
      primary={{
        label: status === "sending" ? t("sending") : t("cta_yes"),
        onClick: status === "sending" ? undefined : send,
        testid: "freshness-yes",
      }}
      secondary={update}
      testid="freshness-ask"
    >
      {children}
    </StatusPage>
  );
}
