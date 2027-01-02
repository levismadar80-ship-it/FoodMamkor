// @ts-check
"use client";

/**
 * MEH-3592: a full group buy offers a waitlist instead of a dead end
 * (Eventbrite: a released ticket emails the first in line). The place is not
 * held — whoever joins first gets it; the copy says so.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import InlineMessage from "@/components/ui/InlineMessage";
import api from "@/lib/api";
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";
import { detailToMessage, isUnverifiedEmailError } from "@/lib/errors";
import { loginHrefBackHere } from "@/lib/safe-redirect";
import { useAskFirst } from "@/components/ui/use-ask-first";
import Pressable from "@/components/ui/Pressable";

/**
 * `waiting`: it is not known yet who is looking or whether she already joined
 * (MEH-4100), so the buttons wait like the join button does.
 * @param {{ gb: any, user: any, waiting?: boolean, onChanged: () => Promise<void> | void }} props
 */
export default function GroupBuyWaitlistPanel({ gb, user, waiting = false, onChanged }) {
  const t = useTranslations("group_buys.detail");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [verifyFirst, setVerifyFirst] = useState(false); // MEH-4900
  const { ask, question } = useAskFirst();

  const act = async (/** @type {"join" | "leave"} */ kind) => {
    if (!user) {
      router.push(loginHrefBackHere());
      return;
    }
    setError("");
    setBusy(true);
    try {
      if (kind === "join") await api.post(`/group-buys/${gb.id}/waitlist`, { quantity: 1 });
      else await api.delete(`/group-buys/${gb.id}/waitlist`);
      await onChanged();
    } catch (error_) {
      setError(detailToMessage(error_.response?.data?.detail) || t("errors.action_failed"));
      setVerifyFirst(isUnverifiedEmailError(error_));
    } finally {
      setBusy(false);
    }
  };

  // Emails go out in the order people signed up, so leaving gives the turn up (MEH-3135).
  const leave = () => ask({ title: t("waitlist_leave_title"), body: t("waitlist_leave_body"), confirm: t("waitlist_leave_confirm"), run: () => act("leave") });

  return (
    <div className="space-y-3" data-testid="group-buy-waitlist">
      <div className={`${surfaceLook("sand", "row", "none")} px-4 py-3 text-fg-muted text-sm text-center`} data-testid="group-buy-full">
        {t("full")}
      </div>
      {gb.user_waitlisted ? (
        <>
          <p className="text-sm text-text text-center" data-testid="group-buy-waitlisted">{t("waitlisted")}</p>
          <Pressable
            type="button"
            onClick={leave}
            busy={busy} disabled={waiting}
            className="min-h-touch w-full text-sm text-fg-muted hover:text-error transition text-center"
          >
            {t("waitlist_leave")}
          </Pressable>
        </>
      ) : (
        <>
          <Button variant="outlined" size="lg" className="w-full" busy={busy} disabled={waiting} onClick={() => act("join")} data-testid="group-buy-waitlist-join">
            {t("waitlist_cta")}
          </Button>
          <p className="text-xs text-fg-muted text-center">{t("waitlist_hint")}</p>
        </>
      )}
      {error && (verifyFirst ? <UnverifiedEmailNotice text={error} /> : <InlineMessage>{error}</InlineMessage>)}
      {question}
    </div>
  );
}
