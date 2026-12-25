// @ts-check
"use client";

/**
 * MEH-2768 — «ביטול ההרשמה לסדנה / לאירוע «{title}»». Loads what the token points at
 * (GET /registrations/{token}) and cancels on one explicit tap
 * (POST /registrations/{token}/cancel) — never on page load, so a mail
 * scanner that pre-fetches the link cannot cancel anyone. Both routes are
 * idempotent; an already-cancelled sign-up just reads «ההרשמה בוטלה.»
 */

import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import api from "@/lib/api";
import { formatEventDate } from "@/lib/format-date";
import InlineMessage from "@/components/ui/InlineMessage";
import { SkeletonBlock } from "@/components/Skeleton";
import StatusPage from "@/components/StatusPage";
import { LinkBreak, WarningCircle } from "@phosphor-icons/react";
import { eventWhen } from "@/lib/event-when";
import useIsraelToday from "@/lib/use-israel-today";

export default function CancelRegistrationClient({ token }) {
  const t = useTranslations("registration.cancel");
  const tDetail = useTranslations("experiences.detail"); // MEH-4020
  const tErr = useTranslations("error");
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
  const dated = info && info.status !== "cancelled" && info.status !== "interested";
  const behind = dated && eventWhen(info.event_date, today) === "past";
  const needsItem = behind && info.kind === "experience";
  useEffect(() => {
    if (!needsItem) return;
    let alive = true;
    api
      .get(`/experiences/${info.item_id}`)
      .then((r) => alive && setRecurring(Boolean(r.data?.is_recurring || r.data?.course_meetings?.length)))
      .catch(() => {}); // unknown: keep the cancel button, as before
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

  const itemHref = info ? `/${info.kind === "event" ? "events" : "experiences"}/${info.item_id}` : null;

  // A dead link reads like every other link page (claim, unsubscribe,
  // draft preview): icon, one line, a way on. It used to be a bare sentence
  // at the top of an empty page (design pass 3, 10/12).
  if (state === "missing" || state === "error") {
    const missing = state === "missing";
    return (
      <StatusPage
        testid="registration-cancel"
        icon={missing ? LinkBreak : WarningCircle}
        title={
          <span role="alert" data-testid="registration-cancel-missing">
            {missing ? t("not_found") : t("generic")}
          </span>
        }
        primary={
          missing
            ? { href: "/", label: t("home") }
            : {
                label: tErr("retry"),
                testid: "registration-cancel-retry",
                onClick: () => {
                  setState("loading");
                  setAttempt((n) => n + 1);
                },
              }
        }
      />
    );
  }

  // MEH-4467: the same layout as the other email-link screens (StatusPage).
  if (!info) {
    return (
      <section className="max-w-md mx-auto px-4 py-12" data-testid="registration-cancel">
        <SkeletonBlock as="div" className="h-6 w-48 mx-auto rounded" aria-busy="true" />
      </section>
    );
  }

  const cancelled = info.status === "cancelled";
  const confirmLabel =
    info.status === "waitlisted"
      ? t("confirm_waitlist")
      : info.status === "interested"
        ? t("confirm_interest")
        : t("confirm");

  return (
    <StatusPage
      testid="registration-cancel"
      icon="seed"
      title={t("title", { kind: info.kind, title: info.title })}
      body={
        <span className="numeric" data-testid="registration-cancel-when">
          {info.status === "interested" || leftInterest
            ? tDetail("by_arrangement")
            : formatEventDate(info.event_date, locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        </span>
      }
      primary={
        cancelled || over
          ? undefined
          : {
              label: state === "cancelling" ? t("cancelling") : confirmLabel,
              onClick: cancel,
              disabled: state === "cancelling",
              testid: "registration-cancel-confirm",
            }
      }
      secondary={{ href: itemHref, label: info.kind === "event" ? t("back_event") : t("back_experience") }}
    >
      {cancelled && (
        <p role="status" className="font-semibold text-text mt-4" data-testid="registration-cancel-done">
          {leftWaitlist ? t("done_waitlist") : leftInterest ? t("done_interest") : t("done")}
        </p>
      )}
      {!cancelled && over && (
        <p className="text-text mt-4" data-testid="registration-cancel-past">
          {info.kind === "event" ? t("past_event") : t("past_experience")}
        </p>
      )}
      {/* MEH-3314: the same link takes a waitlisted visitor off the list. */}
      {!over && info.status === "waitlisted" && (
        <p className="text-text mt-4" data-testid="registration-cancel-waitlisted">
          {t("waitlisted")}
        </p>
      )}
      {failed && (
        <div className="mt-4">
          <InlineMessage>{t("generic")}</InlineMessage>
        </div>
      )}
    </StatusPage>
  );
}
