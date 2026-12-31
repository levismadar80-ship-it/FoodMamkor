// @ts-check
"use client";

/**
 * Module:   producer/dashboard/punch-card/page
 * Purpose:  «כרטיסייה ללקוחות» — the owner switches the card on, says after
 *           how many orders and what the gift is, and sees the card as her
 *           customers do. Reached from «כלים» › «להציע ללקוחות».
 * Touches:  GET / PUT /producers/me/punch-card; GET /producers/me/order-settings
 *           (only to say when customers cannot order yet).
 * Does NOT: hold the rules (the server refuses a raise while the card is on)
 *           or mark a gift as given (the order card does, OrderPunchGift.jsx).
 * Related:  components/public/PunchCard.jsx (the preview) · tools/page.js
 * History:  Sapir 26/12/2026 (the Shopify comparison, item 4).
 */

import { useEffect, useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Link, useRouter } from "@/i18n/navigation";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { detailToMessage } from "@/lib/errors";
import { formatDate } from "@/lib/format-date";
import { readPunchCard, savePunchCard } from "@/lib/punch-card";
import SHARED from "@/lib/server-constants.json";
import { useKeyedRead } from "@/lib/use-keyed-read";
import { useUnsavedGuard } from "@/hooks/useUnsavedGuard";
import Button from "@/components/ui/Button";
import RequiredNote from "@/components/ui/RequiredNote";
import Card from "@/components/ui/Card";
import DashboardPage from "@/components/ui/DashboardPage";
import Heading from "@/components/ui/Heading";
import InlineMessage from "@/components/ui/InlineMessage";
import Input from "@/components/ui/Input";
import Switch from "@/components/ui/Switch";
import PunchCard from "@/components/public/PunchCard";
import { SkeletonRows } from "@/components/Skeleton";
import { parseLimit } from "@/components/dashboard/orders/DailyLimitField";
import { uiNames } from "@/components/ui/UiNames";

const RANGE = { min: SHARED.punch_card_min_needed, max: SHARED.punch_card_max_needed };
const REWARD_MAX = SHARED.punch_card_reward_max;
const START_NEEDED = 10;

/** The saved card, the business's name, and whether it takes orders. */
async function readPunchPage() {
  const [card, me, orders] = await Promise.all([
    readPunchCard(),
    api.get("/producers/me"),
    api.get("/producers/me/order-settings"),
  ]);
  return { card, name: String(me.data.name ?? ""), takesOrders: orders.data?.enabled === true };
}

/** What the form holds for a saved card; a business that never had one starts switched on. */
const formOf = (/** @type {any} */ card) => ({
  active: card.needed === null ? true : card.active,
  needed: String(card.needed ?? START_NEEDED),
  reward: card.reward ?? "",
});

/** What the typed form means beside the saved card. The server refuses a raise
 * while the card is on too: a card must not move away from a customer.
 * @param {any} saved @param {{ active: boolean, needed: string, reward: string }} form */
function readForm(saved, form) {
  const start = formOf(saved);
  const isNew = saved.needed === null;
  const needed = parseLimit(form.needed, RANGE);
  const moved = !isNew && typeof needed === "number" ? needed - saved.needed : 0;
  const reward = form.reward.trim();
  const complete = typeof needed === "number" && reward !== "";
  const raisedWhileOn = moved > 0 && saved.active && form.active;
  return {
    isNew, needed, reward, complete, raisedWhileOn,
    raised: moved > 0,
    lowered: moved < 0,
    dirty: form.active !== start.active || form.needed !== start.needed || form.reward !== start.reward,
    canSave: needed !== undefined && !raisedWhileOn && (complete || !form.active),
  };
}

/** The line under the number of orders.
 * @param {(key: string) => string} t @param {ReturnType<typeof readForm>} read @param {boolean} staysOn */
function neededHelp(t, { lowered, raised }, staysOn) {
  if (lowered) return t("needed_lowered");
  if (staysOn) return t("needed_down_only");
  return raised ? t("needed_raised") : undefined;
}

/** @param {{ saved: any, name: string, onSaved: (card: any) => void }} props */
function PunchCardEditor({ saved, name, onSaved }) {
  const t = useTranslations("dashboard.producer.punch_card");
  const tDash = useTranslations("dashboard.producer");
  const tSettings = useTranslations("dashboard.producer.orders.settings");
  const locale = useLocale();
  const switchId = useId();
  const [form, setForm] = useState(() => formOf(saved));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const read = readForm(saved, form);
  const { isNew, needed, raised, raisedWhileOn, reward, complete, canSave, dirty } = read;
  useUnsavedGuard(dirty && !busy, tDash("unsaved_guard.confirm"));

  const change = (/** @type {Partial<typeof form>} */ patch) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setDone(false);
  };

  const save = async (/** @type {import("react").FormEvent} */ e) => {
    e.preventDefault();
    if (!canSave || busy) return;
    setBusy(true);
    setError("");
    try {
      const card = await savePunchCard({ active: form.active, needed: needed ?? null, reward: reward || null });
      onSaved(card);
      setForm(formOf(card));
      setDone(true);
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tDash("orders.actions.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Card padding="lg">
        <form onSubmit={save} className="space-y-4" data-testid="punch-card-form">
          {/* Before the first save there is no card to switch: the button switches it on. */}
          <RequiredNote />
          {!isNew && <div className="flex items-center justify-between gap-3">
            <span id={switchId} className="font-semibold text-text">{t("active")}</span>
            <Switch checked={form.active} onClick={() => change({ active: !form.active })} aria-labelledby={switchId} data-testid="punch-card-active" />
          </div>}
          {!form.active && saved.active && !raised && <p className="text-sm text-fg-muted" data-testid="punch-card-off-note">{t("off_note")}</p>}
          <Input
            label={t("needed")}
            required
            inputMode="numeric"
            className="max-w-28"
            value={form.needed}
            onChange={(e) => change({ needed: e.target.value })}
            error={needed === undefined || (needed === null && form.active) ? t("needed_range", RANGE) : raisedWhileOn ? t("needed_down_only") : undefined}
            helperText={neededHelp(t, read, saved.active && form.active)}
            data-testid="punch-card-needed"
          />
          <Input
            label={t("reward")}
            required
            value={form.reward}
            maxLength={REWARD_MAX}
            placeholder={t("reward_placeholder")}
            onChange={(e) => change({ reward: e.target.value })}
            helperText={saved.active && reward !== (saved.reward ?? "") ? t("reward_changes_all") : undefined}
            data-testid="punch-card-reward"
          />
          <p className="text-sm text-fg-muted">{uiNames(t("rule"))}</p>
          {saved.active && saved.started_at && (
            <p className="text-sm text-fg-muted" data-testid="punch-card-since">{t("since", { date: formatDate(saved.started_at, locale) })}</p>
          )}
          {saved.gifts_owed > 0 && (
            <p className="text-sm font-medium text-text" data-testid="punch-card-owed">{t("gifts_owed", { count: saved.gifts_owed })}</p>
          )}
          {error && <InlineMessage tone="error" data-testid="punch-card-error">{error}</InlineMessage>}
          <div className="flex flex-col gap-x-3 sm:flex-row sm:items-center">
            <Button type="submit" loading={busy} disabled={!canSave || (!dirty && !isNew)} className="w-full sm:w-auto" data-testid="punch-card-save">
              {isNew ? t("turn_on") : tSettings("save")}
            </Button>
            <span aria-live="polite" className="mt-2 text-sm text-primary empty:mt-0 sm:mt-0">{done ? tSettings("saved") : ""}</span>
          </div>
        </form>
      </Card>
      {form.active && complete && (
        <section className="mt-6" data-testid="punch-card-preview">
          <Heading level={2} size={4} className="mb-2">{t("preview")}</Heading>
          <PunchCard
            name={name}
            card={{ stamps: Math.ceil(needed / 2), needed, reward, full: false, active: true }}
          />
        </section>
      )}
    </>
  );
}

export default function ProducerDashboardPunchCardPage() {
  const router = useRouter();
  const t = useTranslations("dashboard.producer.punch_card");
  const tDash = useTranslations("dashboard.producer");
  const tEvents = useTranslations("dashboard.producer.manage_events");
  const { user, loading: authLoading } = useAuth();
  const isOwner = !authLoading && user?.role === "producer";
  const organizer = user?.producer_kind === "organizer";
  const [attempt, setAttempt] = useState(0);
  const { data, error, setData } = useKeyedRead(isOwner && !organizer ? `${user.id}|${attempt}` : null, readPunchPage);

  useEffect(() => {
    if (authLoading) return;
    if (!isOwner) router.push("/login");
    // An organizer sells nothing (ADR-036), so she has no orders to count.
    else if (organizer) router.replace("/producer/dashboard/tools");
  }, [authLoading, isOwner, organizer, router]);
  if (!isOwner || organizer) return null;

  return (
    <DashboardPage template="settings" data-testid="punch-card-page" back={{ href: "/producer/dashboard/tools", label: tEvents("back_to_tools") }} title={t("title")}>
      {error && (
        <Card padding="lg" role="alert" data-testid="punch-card-load-error" className="text-center">
          <p className="text-fg-muted mb-3">{t("load_error")}</p>
          <Button variant="primary" size="sm" onClick={() => setAttempt((n) => n + 1)}>
            {tDash("section_errors.retry_cta")}
          </Button>
        </Card>
      )}
      {!error && !data && <SkeletonRows count={1} lines={4} rowClassName="bg-surface border border-border rounded-lg p-5" label={tDash("loading_data")} />}
      {!error && data && (
        <>
          {!data.takesOrders && (
            <p className="mb-4 text-sm text-text" data-testid="punch-card-no-orders">
              {t.rich("no_orders", {
                link: (chunks) => <Link href="/producer/dashboard/orders" className="text-primary underline">{chunks}</Link>,
              })}
            </p>
          )}
          <PunchCardEditor saved={data.card} name={data.name} onSaved={(card) => setData((prev) => (prev ? { ...prev, card } : prev))} />
        </>
      )}
    </DashboardPage>
  );
}
