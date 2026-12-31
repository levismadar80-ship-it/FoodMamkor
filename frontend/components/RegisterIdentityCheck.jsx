// @ts-check
"use client";

/**
 * Module:   RegisterIdentityCheck
 * Purpose:  Under «הבא» on the sign-up form's details step: when this business
 *           already has a page (any status, with an account or without), say
 *           so before a second one is created, and name the account it sits
 *           in, masked (MEH-3884, Farmerim 26/11).
 * Touches:  POST /producer-identity-check (read-only;
 *           backend/app/routers/producer_identity_check.py).
 * Does NOT: block the form (Sapir 26/11: warn, she may go on; the admin is
 *           emailed about the pair either way), send an email address (the
 *           server reads only the signed-in user's own one, MEH-328), or
 *           compare names (RegisterNameCheck does). A failed or malformed
 *           answer renders nothing.
 *           The lookup is `useIdentityMatch`: the caller runs it once and
 *           also shows a line by the phone field from the same answer.
 * Related:  components/RegisterNameCheck.jsx (same shape, for the name) ·
 *           app/[locale]/register/producer/steps/DetailsStep.jsx (caller).
 * History:  MEH-3884 (creation) · MEH-3918 (moved from under the phone
 *           field to under «הבא»: its late answer pushed the fields below) ·
 *           MEH-4096 («בקשת גישה»: emails the owner of that same page, through
 *           POST /producer-access-request; the server finds the page again
 *           from the phone, so no business id leaves the browser) ·
 *           MEH-4467 (`match` is a prop; focus target of the phone line) ·
 *           MEH-4590 (a page we prepared that has no account: the same button
 *           asks us for it).
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import api from "@/lib/api";
import { refusalText } from "@/lib/errors";
import { humanCheck, robotRefusal } from "@/lib/human-check";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { AccessRequestResponseSchema, IdentityCheckResponseSchema } from "@/lib/api-responses";
import { validateIsraeliPhone } from "@/lib/validators";

const DEBOUNCE_MS = 600;

/** @typedef {{ owner_email?: string | null }} IdentityMatch */

/**
 * The phone as both calls send it: trimmed, and null unless it is a valid
 * Israeli number. One value for the warning and the button, so the button
 * reaches the page the warning named (rule-5a review, 01/12).
 * @param {string} phone
 * @returns {string | null}
 */
function phoneForCheck(phone) {
  const clean = (phone || "").trim();
  return clean && validateIsraeliPhone(clean) ? clean : null;
}

/**
 * The page this business already has, or null. A signed-in user is checked
 * on her own account even before she types a phone. The answer is kept WITH
 * the phone it was asked for, so an old answer never sits beside a new phone.
 * @param {string} phone
 * @param {boolean} signedIn
 * @param {import("react").RefObject<HTMLElement | null>} hostRef
 * @returns {IdentityMatch | null}
 */
export function useIdentityMatch(phone, signedIn, hostRef) {
  const [answer, setAnswer] = useState(
    /** @type {{ key: string, match: IdentityMatch | null }} */ ({ key: "", match: null })
  );
  const checked = phoneForCheck(phone);
  const phoneOk = checked !== null;
  const key = `${signedIn ? "1" : "0"}|${checked ?? ""}`;

  useEffect(() => {
    if (!phoneOk && !signedIn) return undefined;
    let cancelled = false;
    // Its own box, taken away when she types on: old checks never pile up.
    const box = document.createElement("div");
    const timer = setTimeout(() => {
      hostRef.current?.appendChild(box);
      Promise.resolve()
        .then(() => humanCheck("identity_check", box))
        // Typed on while the check ran: a newer request is on its way.
        .then((human) => (cancelled ? null : api.post("/producer-identity-check", { phone: checked }, ...human)))
        .then((res) => {
          const parsed = IdentityCheckResponseSchema.safeParse(res?.data);
          if (!cancelled && parsed.success) setAnswer({ key, match: parsed.data.match ?? null });
        })
        .catch(() => { /* a hint while typing, never a block: a failed check shows nothing */ });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      box.remove();
    };
  }, [key, checked, phoneOk, signedIn, hostRef]);

  return answer.key === key ? answer.match : null;
}

/**
 * «בקשת גישה»: idle → sending → sent | failed. Kept WITH what was asked (the
 * phone, who asks, and whether the page has an account): another phone or
 * another requester starts from idle, and never sees someone else's receipt.
 * @param {string} phone
 * @param {{ name?: string, email?: string }} requester
 * @param {boolean} owned
 * @param {import("react").RefObject<HTMLElement | null>} hostRef
 */
function useAccessRequest(phone, requester, owned, hostRef) {
  const [state, setState] = useState({ key: "", status: "idle", why: "" });
  // The number of the last request sent: an older one's late answer is dropped.
  const latest = useRef(0);
  const body = {
    phone: phoneForCheck(phone),
    name: (requester.name || "").trim(),
    email: (requester.email || "").trim(),
  };
  const key = JSON.stringify([body.phone, body.name, body.email.toLowerCase(), owned]);
  const current = state.key === key;
  const status = current ? state.status : "idle";
  const send = () => {
    if (status === "sending") return;
    const mine = ++latest.current;
    const settle = (/** @type {string} */ next, why = "") => {
      if (latest.current === mine) setState({ key, status: next, why });
    };
    setState({ key, status: "sending", why: "" });
    Promise.resolve()
      .then(() => humanCheck("access_request", hostRef.current))
      .then((human) => api.post("/producer-access-request", body, ...human))
      .then((res) => {
        const parsed = AccessRequestResponseSchema.safeParse(res?.data);
        settle(parsed.success && parsed.data.sent ? "sent" : "failed");
      })
      .catch((err) => settle("failed", refusalText(err) || robotRefusal(err) || ""));
  };
  return { status, why: current ? state.why : "", send };
}

/**
 * Only when the pressed button took the focus with it: the receipt can also
 * come back while she types in a field, and must not pull her out of it.
 * @param {HTMLElement | null} el
 */
const focusOnMount = (el) => {
  if (!document.activeElement || document.activeElement === document.body) el?.focus();
};

/** @param {{ hostRef: import("react").RefObject<HTMLDivElement | null>, match: IdentityMatch | null, phone: string, requester?: { name?: string, email?: string } }} props */
export default function RegisterIdentityCheck({ hostRef, match, phone, requester = {} }) {
  // One namespace up: the two link labels reuse existing keys (messages-hygiene).
  const t = useTranslations("auth.register");
  const owned = !!match?.owner_email;
  const access = useAccessRequest(phone, requester, owned, hostRef);
  // `contents`: takes no room of its own; the rare tick box appears in it.
  const robotBox = <div ref={hostRef} className="contents" />;
  if (!match) return robotBox;
  // The owner, or we for a page with no account, are told who asked: no name
  // or address, no button.
  const canRequest = !!(requester.name || "").trim() && !!(requester.email || "").trim();

  return (
    <>
    {robotBox}
    <div
      role="status"
      id="register-identity-check"
      // «מה עושים?» under the phone field moves the focus here.
      tabIndex={-1}
      data-testid="register-identity-check"
      className="mt-2 focus-ring rounded-md border border-border bg-surface-card p-3 text-sm text-text text-start"
    >
      <p className="font-medium">{t(owned ? "producer.identity_check.title" : "producer.identity_check.title_unowned")}</p>
      {/* Once the shop was asked for, «you can ask for it» is no longer true. */}
      {(owned || access.status !== "sent") && (
        <p className="mt-1" data-testid="register-identity-check-body">
          {owned ? (
            t.rich("producer.identity_check.body_owned", {
              email: match.owner_email,
              // An address is LTR inside a Hebrew sentence.
              addr: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
            })
          ) : (
            t(canRequest ? "producer.identity_check.body_unowned_request" : "producer.identity_check.body_unowned")
          )}
        </p>
      )}
      {owned && <p className="mt-1 text-fg-muted">{t("producer.identity_check.staff_hint")}</p>}
      {canRequest && access.status === "sent" && (
        <p
          // The button unmounts once sent: focus moves to this line, or a
          // keyboard user is left on <body> (rule-5a review, 01/12).
          ref={focusOnMount}
          tabIndex={-1}
          className="mt-2 focus-ring"
          data-testid="register-identity-check-request-sent"
        >
          {t(owned ? "producer.identity_check.request_sent" : "producer.identity_check.request_shop_sent")}
        </p>
      )}
      {canRequest && access.status === "failed" && (
        <InlineMessage className="mt-2" data-testid="register-identity-check-request-failed">
          {access.why || t("producer.identity_check.request_failed")}
        </InlineMessage>
      )}
      {canRequest && access.status !== "sent" && (
        <Button
          variant="outlined"
          size="sm"
          className="mt-2"
          loading={access.status === "sending"}
          onClick={access.send}
          data-testid="register-identity-check-request"
        >
          {t(owned ? "producer.identity_check.request_access" : "producer.identity_check.request_shop")}
        </Button>
      )}
      <p className="mt-1 flex flex-wrap gap-x-4">
        {owned && (
          <Link href="/login" data-testid="register-identity-check-login" className="inline-flex min-h-11 items-center underline focus-ring md:min-h-8">
            {t("consumer.login_link")}
          </Link>
        )}
        <Link href="/contact" data-testid="register-identity-check-contact" className="inline-flex min-h-11 items-center underline focus-ring md:min-h-8">
          {t("producer.name_check.contact_cta")}
        </Link>
      </p>
    </div>
    </>
  );
}
