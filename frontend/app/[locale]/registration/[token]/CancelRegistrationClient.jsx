// @ts-check
"use client";

/**
 * MEH-2768 — «ביטול ההרשמה לסדנה / לאירוע «{title}»». Loads what the token points at
 * (GET /registrations/{token}) and cancels on one explicit tap
 * (POST /registrations/{token}/cancel) — never on page load, so a mail
 * scanner that pre-fetches the link cannot cancel anyone. Both routes are
 * idempotent; an already-cancelled sign-up just reads «ההרשמה בוטלה»
 */

import { buttonLook } from "@/components/ui/button-look";
import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import api from "@/lib/api";
import { formatEventDate } from "@/lib/format-date";
import InlineMessage from "@/components/ui/InlineMessage";
import { SkeletonBlock } from "@/components/Skeleton";
import ActionRow from "@/components/ui/ActionRow";
import StatusPage from "@/components/StatusPage";
import RefundNote from "@/components/ui/RefundNote";
import DeadEmailLink from "@/components/DeadEmailLink";
import { WarningCircle } from "@phosphor-icons/react";
import { eventWhen } from "@/lib/event-when";
import useIsraelToday from "@/lib/use-israel-today";

// What the page asks, by where she stands.
const WORDS = {
  registered: { title: "title", confirm: "confirm" },
  waitlisted: { title: "title_waitlist", confirm: "confirm_waitlist" },
  interested: { title: "title_interest", confirm: "confirm_interest" },
};

/** Is this a live registration whose day has passed? */
const isBehind = (info, today) =>
  info && info.status !== "cancelled" && info.status !== "interested" && eventWhen(info.event_date, today) === "past";

/** The link is dead, or its registration could not be read. */
function Unreadable({ missing, onRetry }) {
  const t = useTranslations("registration.cancel");
  const tErr = useTranslations("error");
  const title = (
    <span role="alert" data-testid="registration-cancel-missing">
      {missing ? t("not_found") : t("generic")}
    </span>
  );
  if (missing) return <DeadEmailLink testid="registration-cancel" title={title} home={t("home")} />;
  return (
    <StatusPage
      testid="registration-cancel"
      icon={WarningCircle}
      title={title}
      primary={{ label: tErr("retry"), testid: "registration-cancel-retry", onClick: onRetry }}
    />
  );
}

/** A button still loading: as wide and tall as the words it will hold. */
function ButtonShape({ children }) {
  return (
    <SkeletonBlock as="div" className={`invisible ${buttonLook("outlined", "lg")}`}>
      <span className="invisible">{children}</span>
    </SkeletonBlock>
  );
}

/** The link to the event or the workshop itself. */
function backTo(info, t) {
  if (info.kind === "event") return { href: `/events/${info.item_id}`, label: t("back_event") };
  return { href: `/experiences/${info.item_id}`, label: t("back_experience") };
}

export default function CancelRegistrationClient({ token }) {
  const t = useTranslations("registration.cancel");
  const tDetail = useTranslations("experiences.detail"); // MEH-4020
  const locale = useLocale();
  const [attempt, setAttempt] = useState(0);
  const [info, setInfo] = useState(null);
  const [state, setState] = useState("loading"); // loading | ready | missing | cancelling | error
  const [failed, setFailed] = useState(false);
  // MEH-3314: what she cancelled — a waitlist place reads differently once gone.
  const [leftWaitlist, setLeftWaitlist] = useState(false);
  // MEH-4020: an «interested» row (a by-arrangement workshop) has no date —
  // event_date is the API's placeholder — and its link removes the details.
  const [leftInterest, setLeftInterest] = useState(false);

  const today = useIsraelToday();
  // A recurring workshop's row may carry its first date, so only the workshop
  // itself can say it is over.
  const [recurring, setRecurring] = useState(null);
  const behind = isBehind(info, today);
  const needsItem = behind && info.kind === "experience";
  useEffect(() => {
    if (!needsItem) return;
    let alive = true;
    api
      .get(`/experiences/${info.item_id}`)
      .then((r) => alive && setRecurring(Boolean(r.data?.is_recurring || r.data?.course_meetings?.length)))
      .catch(() => { /* unknown: keep the cancel button, as before; lib/api.js reported a 5xx */ }); // unknown: keep the cancel button, as before
    return () => {
      alive = false;
    };
  }, [needsItem, info?.item_id]);
  const over = behind && (info.kind === "event" || recurring === false);

  useEffect(() => {
    let alive = true;
    api
      .get(`/registrations/${encodeURIComponent(token)}`)
      .then((r) => {
        if (!alive) return;
        setInfo(r.data);
        setState("ready");
      })
      .catch((err) => alive && setState(err.response?.status === 404 ? "missing" : "error"));
    return () => {
      alive = false;
    };
  }, [token, attempt]);

  const cancel = async () => {
    setFailed(false);
    setState("cancelling");
    try {
      const r = await api.post(`/registrations/${encodeURIComponent(token)}/cancel`);
      setLeftWaitlist(info?.status === "waitlisted");
      setLeftInterest(info?.status === "interested");
      setInfo(r.data);
    } catch {
      setFailed(true);
    } finally {
      setState("ready");
    }
  };

  // A dead link reads like every other link page (claim, unsubscribe,
  // draft preview): icon, one line, a way on. It used to be a bare sentence
  // at the top of an empty page (design pass 3, 10/12).
  if (state === "missing" || state === "error") {
    return (
      <Unreadable
        missing={state === "missing"}
        onRetry={() => {
          setState("loading");
          setAttempt((n) => n + 1);
        }}
      />
    );
  }

  if (!info || state === "loading") {
    return (
      // The loaded page's own sizes: it is centred, so any difference in height
      // moves everything when the answer comes (layout shift 0.105 on a phone,
      // MEH-4467). The title is two lines, and the buttons hold their real words,
      // hidden, in the same row, so they follow the copy and the screen width.
      <StatusPage testid="registration-cancel" icon="seed">
        <div aria-busy="true">
          <SkeletonBlock as="div" watch className="h-20 w-64 rounded mx-auto mb-3" />
          <SkeletonBlock as="div" className="h-7 w-48 rounded mx-auto" />
          <ActionRow className="mt-8 gap-3 sm:mx-auto">
            <ButtonShape>{t("confirm")}</ButtonShape>
            <ButtonShape>{t("back_event")}</ButtonShape>
          </ActionRow>
        </div>
      </StatusPage>
    );
  }

  const when =
    info.status === "interested" || leftInterest
      ? tDetail("by_arrangement")
      : formatEventDate(info.event_date, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const back = backTo(info, t);

  if (info.status === "cancelled") {
    let done = "done";
    if (leftWaitlist) done = "done_waitlist";
    else if (leftInterest) done = "done_interest";
    return (
      <StatusPage
        testid="registration-cancel"
        icon="seed"
        title={
          <span role="status" data-testid="registration-cancel-done">
            {t(done)}
          </span>
        }
        body={info.title}
        primary={back}
      >
        <p className="mt-1 text-fg-muted numeric" data-testid="registration-cancel-when">
          {when}
        </p>
        {info.refund_from && <p className="mt-3 text-text"><RefundNote name={info.refund_from} testId="registration-refund-note" /></p>}
        {leftInterest && <p className="mt-3 text-fg-muted">{t("done_interest_body")}</p>}
      </StatusPage>
    );
  }

  // MEH-3314: the same link takes a waitlisted visitor off the list.
  const waitlisted = info.status === "waitlisted";
  const { title, confirm } = WORDS[info.status] ?? WORDS.registered;
  const busy = state === "cancelling";
  return (
    <StatusPage
      testid="registration-cancel"
      icon="seed"
      title={t(title, { kind: info.kind, title: info.title })}
      primary={
        over
          ? undefined
          : {
              label: busy ? t("cancelling") : t(confirm),
              onClick: cancel,
              disabled: busy,
              danger: true,
              testid: "registration-cancel-confirm",
            }
      }
      secondary={back}
    >
      <p className="text-fg-muted text-lg numeric" data-testid="registration-cancel-when">
        {when}
      </p>
      {over && (
        <p className="mt-3 text-text" data-testid="registration-cancel-past">
          {info.kind === "event" ? t("past_event") : t("past_experience")}
        </p>
      )}
      {!over && waitlisted && (
        <p className="mt-3 text-text" data-testid="registration-cancel-waitlisted">
          {t(info.waitlist_offered ? "waitlist_offered" : "waitlisted")}
        </p>
      )}
      {failed && <InlineMessage className="mt-3">{t("generic")}</InlineMessage>}
    </StatusPage>
  );
}
