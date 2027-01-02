// @ts-check
"use client";

/**
 * Module:   StaffCard
 * Purpose:  «צוות להזמנות» on the owner's «כלים» tab (MEH-3526): who handles
 *           the business's orders and which of them, an invite by email,
 *           remove, send again.
 * Touches:  GET /producers/me/order-settings (404 = ordering off → no card) ·
 *           GET /producers/me/order-windows ·
 *           GET/POST /producers/me/staff · PATCH/DELETE /producers/me/staff/{id}.
 * Does NOT: decide the cap or who may join — the server does (limits.py
 *           MAX_STAFF, producer_staff.py); its Hebrew 409 is shown as is.
 *           Never shown to staff: the tools tab is the owner's.
 * Related:  lib/staff.js · app/[locale]/staff-invite/StaffInviteClient.jsx.
 * History:  MEH-3526 (creation); MEH-4031 (its own «צוות» group heading);
 *           MEH-4821 (one closed row, as the other tools);
 *           MEH-4467 (one branch, or deliveries only, 26/12/2026).
 */

import { useCallback, useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { UsersFour } from "@phosphor-icons/react";
import { PrivateName } from "@/components/PrivateScreen";
import Button from "@/components/ui/Button";
import DisclosureRow from "@/components/ui/DisclosureRow";
import Heading from "@/components/ui/Heading";
import EmailField from "@/components/ui/EmailField";
import { AutofillScope } from "@/components/ui/autofill-scope";
import InlineMessage from "@/components/ui/InlineMessage";
import UnverifiedEmailNotice from "@/components/UnverifiedEmailNotice";
import { detailToMessage, isUnverifiedEmailError } from "@/lib/errors";
import OrderScopeSelect from "@/components/dashboard/orders/OrderScopeSelect";
import { orderGroups, scopeBody, scopeValue } from "@/lib/order-scope";
import { loadSettings, loadWindows } from "@/lib/product-orders";
import { isolate } from "@/lib/bidi";
import { useAskFirst } from "@/components/ui/use-ask-first";
import { changeStaffOrders, inviteStaff, listStaff, removeStaff } from "@/lib/staff";
import { uiNames } from "@/components/ui/UiNames";

/** The server's Hebrew reason, or our own fallback. */
const reason = (/** @type {any} */ err, /** @type {string} */ fallback) =>
  detailToMessage(err?.response?.data?.detail) || fallback;

/** @param {{ row: any, groups: import("@/lib/order-scope").OrderGroups, onScope: (value: string) => Promise<boolean>, onRemove: () => void, onResend: (email: string) => void, busy: boolean }} props */
function StaffRow({ row, groups, onScope, onRemove, onResend, busy }) {
  const t = useTranslations("dashboard.producer.staff");
  const statusKey = row.status === "active" ? "status_active" : row.expired ? "status_expired" : "status_pending";
  const [scope, setScope] = useState(scopeValue(row));
  const [saved, setSaved] = useState(false);
  const removeId = useId();
  /** Shown at once; a refused save puts the saved choice back. @param {string} next */
  const changeScope = async (next) => {
    setScope(next);
    setSaved(false);
    const kept = await onScope(next);
    setSaved(kept);
    if (!kept) setScope(scopeValue(row));
  };
  return (
    <li data-testid="staff-row" className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-text [overflow-wrap:anywhere]" dir="ltr">{row.email}</p>
        <p data-testid="staff-row-status" className="text-xs text-fg-muted">{t(statusKey)}</p>
      </div>
      <PrivateName id={removeId}>{t("remove_aria", { email: row.email })}</PrivateName>
      <div className="flex gap-2">
        {row.expired && (
          <Button variant="outlined" size="sm" busy={busy} onClick={() => onResend(row.email)} data-testid="staff-resend">
            {t("resend")}
          </Button>
        )}
        <Button
          variant="outlined"
          size="sm"
          busy={busy}
          onClick={onRemove}
          aria-labelledby={removeId}
          data-testid="staff-remove"
        >
          {t("remove")}
        </Button>
      </div>
      <div className="w-full empty:hidden">
        <OrderScopeSelect groups={groups} value={scope} onChange={changeScope} who={row.email} saved={saved} data-testid="staff-scope" />
      </div>
    </li>
  );
}

const NO_GROUPS = orderGroups({});

/** One read of the card's state. Never throws: a failure is `failed`. */
async function fetchStaff() {
  try {
    const settings = await loadSettings();
    if (settings === null) return { on: false, staff: [], max: 0, failed: false, groups: NO_GROUPS };
    const [data, week] = await Promise.all([listStaff(), loadWindows()]);
    const groups = orderGroups({ windows: week.windows, points: week.pickupPoints, ships: settings.shipping_enabled });
    return { on: true, staff: data.staff, max: data.max_staff, failed: false, groups };
  } catch {
    return { on: true, staff: [], max: 0, failed: true, groups: NO_GROUPS };
  }
}

/** The list, its loading and its load error. */
function useStaff() {
  const [state, setState] = useState(/** @type {{ on: boolean, staff: any[], max: number, failed: boolean, groups: import("@/lib/order-scope").OrderGroups } | null} */ (null));
  useEffect(() => {
    let live = true;
    fetchStaff().then((next) => live && setState(next));
    return () => {
      live = false;
    };
  }, []);
  const reload = useCallback(async () => setState(await fetchStaff()), []);
  return { state, reload };
}

/** @param {{ onSend: (email: string, scope: string) => Promise<boolean>, groups: import("@/lib/order-scope").OrderGroups, busy: boolean, full: boolean }} props */
function InviteForm({ onSend, groups, busy, full }) {
  const t = useTranslations("dashboard.producer.staff");
  const [email, setEmail] = useState("");
  const [scope, setScope] = useState("all");
  const submit = async (/** @type {import("react").FormEvent} */ e) => {
    e.preventDefault();
    if (email.trim() && (await onSend(email.trim(), scope))) {
      setEmail("");
      setScope("all");
    }
  };
  if (full) return <InlineMessage tone="info" data-testid="staff-full">{t("full")}</InlineMessage>;
  return (
    <form onSubmit={submit} className="flex flex-col gap-3" data-testid="staff-invite-form">
      <div>
        {/* MEH-4467: the invited person's email, not the owner's own. */}
        <AutofillScope>
        <EmailField
          label={t("email_label")}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          autoComplete="off"
            data-testid="staff-email"
        />
        </AutofillScope>
      </div>
      <OrderScopeSelect groups={groups} value={scope} onChange={setScope} data-testid="staff-invite-scope" />
      <Button type="submit" busy={busy} className="sm:self-start" data-testid="staff-invite-submit">
        {t("invite")}
      </Button>
    </form>
  );
}

/** The card's address: /producer/dashboard/tools#staff (lib/whats-new.js UPDATE_LINKS). */
const STAFF_ANCHOR = "staff";

export default function StaffCard() {
  const t = useTranslations("dashboard.producer.staff");
  const tErr = useTranslations("dashboard.producer.section_errors");
  const tFailed = useTranslations("dashboard.producer.orders.actions");
  const tGroups = useTranslations("dashboard.producer.quick_links.groups");
  const tAsk = useTranslations("ask_first");
  const { ask, question } = useAskFirst();
  const { state, reload } = useStaff();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(/** @type {{ tone: "error" | "success", text: string, verifyFirst?: boolean } | null} */ (null));

  const run = async (/** @type {() => Promise<any>} */ action, /** @type {string | null} */ success) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      if (success) setMessage({ tone: "success", text: success });
      await reload();
      return true;
    } catch (err) {
      setMessage({ tone: "error", text: reason(err, tFailed("failed")), verifyFirst: isUnverifiedEmailError(err) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const send = (/** @type {string} */ email, /** @type {string | undefined} */ scope = undefined) =>
    run(() => inviteStaff(email, scope === undefined ? undefined : scopeBody(scope)), t("sent", { email }));

  // The card mounts after its read, past the browser's own jump to the hash
  // («מה חדש» links here).
  const shown = Boolean(state?.on);
  useEffect(() => {
    if (!shown || window.location.hash !== `#${STAFF_ANCHOR}`) return;
    const section = document.getElementById(STAFF_ANCHOR);
    const row = section?.querySelector("details");
    if (row) row.open = true;
    section?.scrollIntoView({ block: "start" });
  }, [shown]);

  if (!state || !state.on) return null;
  // An expired invite stops counting toward the cap (producer_staff.py `_counted`).
  const counted = state.staff.filter((row) => !row.expired).length;
  return (
    // MEH-4031: its own «צוות» group on the tab, so it no longer reads as part
    // of «תוכן» above it. The heading lives here, not in the page, so it hides
    // with the card (organizer, ordering off) and never stands alone.
    <section id={STAFF_ANCHOR} data-testid="tools-group-staff" className="mt-8 scroll-mt-40">
      <Heading level={2} className="text-lg mb-4">{tGroups("staff_heading")}</Heading>
      <DisclosureRow
        look="box"
        testId="staff-card"
        summaryTestId="staff-open"
        icon={<UsersFour size={20} aria-hidden="true" className="shrink-0 text-primary" />}
        label={<Heading level={3} size={4}>{t("heading")}</Heading>}
        sub={state.failed ? undefined : <span data-testid="staff-count">{t("count", { count: counted, max: state.max })}</span>}
      >
        <div className="space-y-4 px-4 pb-4">
        {state.failed ? (
          <div className="space-y-2" data-testid="staff-load-error">
            <InlineMessage tone="error">{t("load_error")}</InlineMessage>
            <Button variant="outlined" size="sm" onClick={reload}>{tErr("retry_cta")}</Button>
          </div>
        ) : (
          <>
            <p className="text-sm text-fg-muted">{uiNames(t("intro", { max: state.max }))}</p>
            {state.staff.length === 0 ? (
              <p data-testid="staff-empty" className="text-sm text-fg-muted">{t("empty")}</p>
            ) : (
              <ul className="divide-y divide-border" data-testid="staff-list">
                {state.staff.map((row) => (
                  <StaffRow key={row.id} row={row} groups={state.groups} busy={busy} onScope={(value) => run(() => changeStaffOrders(row.id, scopeBody(value)), null)} onRemove={() => ask({
                    title: tAsk("staff.title", { email: isolate(row.email) }),
                    body: tAsk(row.status === "active" ? "staff.body" : "staff.body_invite"),
                    confirm: tAsk("staff.confirm"),
                    run: () => run(() => removeStaff(row.id), null),
                  })} onResend={(email) => send(email)} />
                ))}
              </ul>
            )}
            <InviteForm onSend={send} groups={state.groups} busy={busy} full={counted >= state.max} />
          </>
        )}
        {message?.verifyFirst && <UnverifiedEmailNotice text={message.text} />}
        {message && !message.verifyFirst && <InlineMessage tone={message.tone} data-testid="staff-message">{message.text}</InlineMessage>}
        {question}
        </div>
      </DisclosureRow>
    </section>
  );
}
