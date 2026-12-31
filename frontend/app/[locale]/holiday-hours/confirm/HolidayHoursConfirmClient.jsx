// @ts-check
"use client";

/**
 * Module:   HolidayHoursConfirmClient
 * Purpose:  MEH-4568. The page the pre-holiday email links to: it saves
 *           the owner's choice (as usual / closed / stop the reminders) for
 *           the coming holiday days and shows the result.
 * Touches:  POST /holiday-hours/confirm (backend/app/routers/holiday_hours.py).
 * Does NOT: check the link (the server checks the signed token).
 */

import { LinkBreak } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import StatusPage from "@/components/StatusPage";
import api from "@/lib/api";
import useEmailLinkAction from "@/hooks/useEmailLinkAction";
import { ORDERS_HREF } from "@/lib/closed-day-orders";

const EDIT_HREF = "/producer/dashboard/edit?group=location";

/**
 * MEH-4568: the owner answers the pre-holiday hours email.
 *
 * REUSES: hooks/useEmailLinkAction.js, with freshness/confirm — nothing is
 * posted on mount; she presses the button, which repeats her choice.
 *
 * @param {{ token: string, choice: "as_usual" | "closed" | "stop" }} props
 */
export default function HolidayHoursConfirmClient({ token, choice }) {
  const t = useTranslations("producer.holiday_hours");
  const tFresh = useTranslations("page_freshness");
  const tErr = useTranslations("error");
  const tClosed = useTranslations("producer.holiday_hours.closed_day_orders");
  const { status, send, result } = useEmailLinkAction(
    () => api.post("/holiday-hours/confirm", { token, choice }),
    Boolean(token),
  );

  const other = { href: EDIT_HREF, label: t("other_hours"), testid: "holiday-hours-other" };
  const home = { href: "/", label: t("home"), testid: "holiday-hours-home" };
  const texts = {
    as_usual: { ask: t("ask_as_usual"), cta: t("as_usual_cta"), done: t("done_as_usual") },
    closed: { ask: t("ask_closed"), cta: t("closed_cta"), done: t("done_closed") },
    stop: { ask: t("ask_stop"), cta: t("stop_cta"), done: t("done_stop") },
  }[choice];

  if (status === "done") {
    // MEH-4568 review: nothing written = the days were already set (an
    // earlier answer, or the editor); never claim a change that did not happen.
    if (choice !== "stop" && result?.written === 0) {
      return (
        <StatusPage
          icon="seed"
          title={t("already_set")}
          body={t("already_set_body")}
          primary={other}
          testid="holiday-hours-already"
        />
      );
    }
    // MEH-4467: the server counts the orders already accepted on the days just
    // closed, so an owner who is signed out hears of them too.
    const orders = choice === "closed" ? (result?.orders ?? null) : 0;
    if (orders !== 0) {
      return (
        <StatusPage
          icon="seed"
          title={t("done_title")}
          body={orders === null ? tClosed("check_failed") : tClosed("count", { count: orders })}
          primary={{ href: ORDERS_HREF, label: tClosed("action"), testid: "holiday-hours-orders" }}
          secondary={home}
          testid="holiday-hours-done"
        />
      );
    }
    return (
      <StatusPage icon="seed" title={choice === "stop" ? t("done_stop_title") : t("done_title")} body={texts.done} primary={home} testid="holiday-hours-done" />
    );
  }
  if (status === "refused") {
    return (
      <StatusPage
        icon={LinkBreak}
        title={t("refused_title")}
        body={t("refused_body")}
        primary={other}
        testid="holiday-hours-refused"
      />
    );
  }
  if (status === "dead") {
    // Design sweep 21/12: the whole explanation sat in a 3-line h1. Now a
    // short title and a body line, as on /freshness/confirm, and a button
    // that says where it goes.
    return (
      <StatusPage
        icon={LinkBreak}
        title={tFresh("dead_title")}
        body={t("dead_body")}
        primary={{ ...other, label: t("edit_hours") }}
        testid="holiday-hours-dead"
      />
    );
  }
  if (status === "retry") {
    return (
      <StatusPage
        icon={LinkBreak}
        title={tErr("generic")}
        primary={{ label: tErr("retry"), onClick: send, testid: "holiday-hours-retry" }}
        secondary={other}
      />
    );
  }
  return (
    <StatusPage
      icon="seed"
      title={texts.ask}
      primary={{
        label: status === "sending" ? tFresh("sending") : texts.cta,
        onClick: status === "sending" ? undefined : send,
        danger: choice === "stop",
        testid: "holiday-hours-yes",
      }}
      secondary={choice === "stop" ? undefined : other}
      testid="holiday-hours-ask"
    />
  );
}
