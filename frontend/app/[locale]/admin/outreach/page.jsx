// @ts-check
"use client";

import { useMemo, useState } from "react";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import { Phone } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";
import api from "@/lib/api";
import { useNow } from "@/lib/use-israel-today";
import { useKeptDraft } from "@/lib/use-kept-draft";
import { useUserApi } from "@/lib/use-api";
import { useAdminAction } from "@/lib/use-admin-action";
import { useAdminList } from "@/lib/use-admin-list";
import { useAskFirst } from "@/lib/use-ask-first";
import { showToast } from "@/lib/toast";
import { detailToMessage } from "@/lib/errors";
import { getWhatsAppHref, normalizePhone } from "@/lib/utils";
import { telHref } from "@/lib/contact-method";
import { instagramHandle, instagramUrl } from "@/lib/social-links";
import Input from "@/components/ui/Input";
import AdminLoadError from "@/components/admin/AdminLoadError";
import Pagination from "@/components/Pagination";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import { formatDate } from "@/lib/format-date";
import InlineMessage from "@/components/ui/InlineMessage";
import { copyText } from "@/lib/clipboard";
import { publicOrigin } from "@/lib/admin-host";
import { DemoDraftCell, SELF_REQUEST_SOURCE, SelfRequestBadge } from "@/components/admin/OutreachDemoRequest";
import PageTitle from "@/components/ui/PageTitle";
import ExternalLink from "@/components/ui/ExternalLink";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import Pressable from "@/components/ui/Pressable";
import { SkeletonTable } from "@/components/Skeleton";
import DataTable from "@/components/ui/DataTable";
import SHARED from "@/lib/server-form-constants.json";
import { serverTextLimit } from "@/lib/server-text-limit";
import { uiNames } from "@/components/ui/UiNames";

/**
 * /admin/outreach — manual lead pipeline (MEH-22).
 *
 * The flow:
 *   1. Admin adds leads manually (city + category + name + phone/instagram).
 *   2. Each lead advances through a status pipeline: new → contacted →
 *      replied → registered (or declined).
 *   3. "קישור הרשמה" mints a single-use prefill token that pre-populates
 *      the /register/producer form — prospect's only friction is a password.
 *   4. One WhatsApp message with the prefilled signup link (MEH-4407).
 *   5. Call-script modal shown before the admin picks up the phone.
 *   6. Top-of-page counters: פניתי / ענו / נרשמו.
 *
 * No Claude web search per plan Q1=b.
 *
 * i18n (MEH-475 PR-B): all strings via `useTranslations("admin")`.
 * Status labels resolved per render via t(`outreach.status.${id}`).
 * WA template titles/bodies resolved per render via
 * t(`outreach.wa_templates.${key}_title`) and
 * t.raw(`outreach.wa_templates.${key}_body`) — raw is required to keep
 * literal {name}/{prefillUrl} placeholders for client-side replaceAll.
 */

const STATUS_ORDER = ["new", "contacted", "replied", "registered", "declined"];

// MEH-475: template metadata only — titles/bodies resolved at render
// via next-intl. Bodies use t.raw() so {name} and {prefillUrl}
// placeholders survive verbatim for client-side replaceAll.
// MEH-4407: one message per stage, in the wording of the mehamakor-daily-outreach
// skill (its facts sheet). The first contact itself goes out by that skill.
const WA_TEMPLATE_KEYS = [{ key: "signup" }];

// MEH-2566: staging carried 323 leads in one render (82,000px on a phone).
// The list is paged client-side — the endpoint already returns the filtered
// set, newest first, so a slice keeps order and filters exact.
const PAGE_SIZE = 25;

export default function AdminOutreachPage() {
  const t = useTranslations("admin");
  const tAsk = useTranslations("ask_first");
  const { ask, question } = useAskFirst();
  const tShare = useTranslations("share");
  const locale = useLocale();
  const [cityFilter, setCityFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  // MEH-2633: null = every source. "community" and "self_request" (the
  // business asked for a sample page) are offered — "manual" is
  // "everything else" to an admin, and a chip for it would just be the
  // complement of this one.
  const [sourceFilter, setSourceFilter] = useState(null);
  const [page, setPage] = useState(1);
  const { run, isBusy } = useAdminAction();
  const [addOpen, setAddOpen] = useState(false);
  const [scriptOpen, setScriptOpen] = useState(false);
  const [waLeadId, setWaLeadId] = useState(null);
  /** @type {Record<string, string>} */
  const params = {};
  if (cityFilter) params.city = cityFilter;
  if (statusFilter !== "all") params.status = statusFilter;
  if (sourceFilter) params.source = sourceFilter;
  const list = useAdminList("/admin/outreach", { params });
  const summary = useUserApi("/admin/outreach/metrics/summary");
  const leads = list.rows;
  const metrics = summary.data ?? {};
  // The counters and the rows arrive together, as before: no zero counters
  // next to real rows.
  const loading = list.loading || (summary.data === undefined && !summary.error);
  // MEH-2096: a failed read of either is an error row, never «no leads» or
  // the previous numbers.
  const loadError = Boolean(list.error || summary.error);
  const load = () => {
    list.reload();
    summary.mutate();
  };
  const setLeads = list.update;
  // A new filter starts from page 1 (the filter setters below); a shrinking
  // list (status change, delete) never strands the view past its last page.
  const filterBy = (setFilter) => (value) => {
    setFilter(value);
    setPage(1);
  };
  const totalPages = Math.max(1, Math.ceil(leads.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageLeads = leads.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // MEH-2633. Deliberately no success toast: `load()` refreshes and the row
  // then shows the thanked date, which is the feedback. A failure surfaces the
  // backend's own Hebrew `detail` (the 409 rules each have their own
  // sentence in admin_outreach.thank_suggester), so this adds no frontend copy
  // and cannot drift from what the server actually enforced.
  // MEH-4467: `run` drops a second press on the same lead while the first is out.
  const handleThankSuggester = (id) => run(`thank:${id}`, async () => {
    try {
      await api.post(`/admin/outreach/${id}/thank-suggester`);
      load();
    } catch (err) {
      showToast.error(detailToMessage(err.response?.data?.detail) || t("outreach.toasts.generic_error"));
    }
  });

  const handleStatusChange = (id, status) => run(`status:${id}`, async () => {
    await api
      .patch(`/admin/outreach/${id}`, { status })
      .then(() => {
        showToast.success(t("outreach.toasts.status_updated"));
        load();
      })
      .catch(() => showToast.error(t("outreach.toasts.status_failed")));
  });

  const handleMintToken = (id) => run(`mint:${id}`, async () => {
    try {
      const r = await api.post(`/admin/outreach/${id}/prefill-token`);
      setLeads((prev) => prev.map((l) => (l.id === id ? r.data : l)));
      // Copy the link to clipboard immediately so the admin can paste
      // it into WhatsApp / the phone call.
      const url = `${publicOrigin()}/register/producer?prefill=${r.data.prefill_token}`;
      // The prefill was created either way; the toast says whether the link
      // really reached the clipboard (it used to say «הועתק» on a failed copy).
      if (await copyText(url)) showToast.success(tShare("copied_toast"));
      else showToast.error(t("outreach.toasts.copy_failed"));
    } catch {
      showToast.error(t("outreach.toasts.prefill_failed"));
    }
  });

  const handleDelete = (id) => run(`delete:${id}`, async () => {
    try {
      await api.delete(`/admin/outreach/${id}`);
      showToast.success(t("outreach.toasts.lead_deleted"));
      load();
    } catch {
      showToast.error(t("outreach.toasts.delete_failed"));
    }
  });

  const activeWaLead = useMemo(
    () => leads.find((l) => l.id === waLeadId) || null,
    [waLeadId, leads],
  );

  return (
    <div className="space-y-6">
      {question}
      {/* Header + aggregate metrics */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <PageTitle kind="tool">{t("outreach.title")}</PageTitle>
        <Pressable
          type="button"
          onClick={() => setScriptOpen(true)}
          className="tap-area text-sm text-primary hover:underline inline-flex items-center gap-1.5"
        >
          <Phone size={16} aria-hidden="true" />
          {t("outreach.call_script_btn")}
        </Pressable>
      </div>

      {/* MEH-2566: the five counters ARE the status filter — one chip row in
          brand colours instead of a counter grid plus a separate <select>.
          «סה"כ» clears the filter; declined («סירבה») gets a chip too, so every
          status stays reachable. */}
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("outreach.columns.status")} data-testid="outreach-status-chips">
        {[["all", t("outreach.metrics.total"), metrics.total], ...STATUS_ORDER.map((s) => [
          s,
          s === "declined" ? t(`outreach.status.${s}`) : t(`outreach.metrics.${s}`),
          metrics[s],
        ])].map(([id, label, count]) => (
          <StatusChip
            key={id}
            id={id}
            label={label}
            count={count}
            active={statusFilter === id}
            onClick={() => filterBy(setStatusFilter)(id)}
          />
        ))}
      </div>

      {/* MEH-2633: source is a SECOND axis, so it gets its own group rather
          than joining the status row above — one aria-label cannot describe
          both, and a chip that silently ANDs with a status chip is clearer
          when it is visibly separate. */}
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("outreach.badge_community")} data-testid="outreach-source-chips">
        <StatusChip
          id="community"
          label={t("outreach.badge_community")}
          count={metrics.community}
          active={sourceFilter === "community"}
          onClick={() => filterBy(setSourceFilter)(sourceFilter === "community" ? null : "community")}
        />
        <StatusChip
          id={SELF_REQUEST_SOURCE}
          label={t("outreach.demo.badge")}
          count={metrics.self_request}
          active={sourceFilter === SELF_REQUEST_SOURCE}
          onClick={() => filterBy(setSourceFilter)(sourceFilter === SELF_REQUEST_SOURCE ? null : SELF_REQUEST_SOURCE)}
        />
      </div>

      {/* Filters + add */}
      <div className="flex flex-col md:flex-row md:flex-wrap gap-3">
        <Input inline size="md"
          placeholder={t("outreach.filters.city_placeholder")}
          aria-label={t("outreach.filters.city_placeholder")}
          value={cityFilter}
          onChange={(e) => filterBy(setCityFilter)(e.target.value)}
          className="flex-1 md:min-w-56"
        />
        <Button
          type="button"
          onClick={() => setAddOpen(true)}
          data-testid="outreach-new-lead"
          variant="primary" size="sm"
        >
          {t("outreach.filters.new_lead")}
        </Button>
      </div>

      {/* Leads table */}
      <DataTable
        columns={[
          t("outreach.columns.name"),
          t("outreach.columns.city"),
          t("outreach.columns.category"),
          t("outreach.columns.phone"),
          t("outreach.columns.instagram"),
          t("outreach.columns.status"),
          t("outreach.columns.actions"),
        ]}
      >
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} className="py-2">
                    <SkeletonTable rowsOnly rows={5} cols={7} label={t("outreach.loading_leads")} />
                  </td>
                </tr>
              )}
              {!loading && loadError && (
                <tr>
                  <td colSpan={7} className="py-6">
                    <AdminLoadError onRetry={load} testId="admin-outreach-load-error" />
                  </td>
                </tr>
              )}
              {!loading && !loadError && leads.length === 0 && (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-muted">
                    {uiNames(t("outreach.empty"))}
                  </td>
                </tr>
              )}
              {!loading &&
                pageLeads.map((lead) => (
                  <tr key={lead.id} className="align-top">
                    <td className="px-3 py-3 font-medium">
                      {lead.name}
                      {lead.source === "community" && (
                        <span
                          className="ms-2 align-middle inline-block text-compact px-2 py-0.5 rounded-full bg-green-50 text-primary border border-border"
                          data-testid={`community-badge-${lead.id}`}
                        >
                          {t("outreach.badge_community")}
                        </span>
                      )}
                      <SelfRequestBadge lead={lead} t={t} />
                      <DemoDraftCell
                        lead={lead}
                        t={t}
                        onSent={(id) => handleStatusChange(id, "contacted")}
                      />
                      {lead.suggestion_reason && (
                        <p className="mt-1 text-xs text-muted font-normal whitespace-pre-line">
                          {lead.suggestion_reason}
                        </p>
                      )}
                      {(lead.suggested_by_name || lead.suggested_by_email) && (
                        <p className="mt-1 text-xs text-muted font-normal">
                          {lead.suggested_by_name || "—"}
                          {lead.suggested_by_email && (
                            <ExternalLink
                              href={`mailto:${lead.suggested_by_email}`}
                              className="ms-2 inline-flex items-center min-h-touch md:min-h-8 text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
                            >
                              {/* dir="ltr" on the address alone, so ms-2 stays the gap after the name (MEH-4605). */}
                              <bdi dir="ltr">{lead.suggested_by_email}</bdi>
                            </ExternalLink>
                          )}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-3 text-muted" data-label={t("outreach.columns.city")} data-empty={lead.city ? undefined : ""}>{lead.city || "—"}</td>
                    <td className="px-3 py-3 text-muted" data-label={t("outreach.columns.category")} data-empty={lead.category ? undefined : ""}>{lead.category || "—"}</td>
                    {/* MEH-2426: dir="ltr" moved from the <td> to the value, so
                        the stacked-card label keeps the RTL start side. */}
                    <td className="px-3 py-3 text-muted" data-label={t("outreach.columns.phone")} data-empty={lead.phone ? undefined : ""}>
                      {lead.phone ? (
                        <ExternalLink href={telHref(lead.phone) ?? undefined} dir="ltr" className="inline-flex items-center min-h-touch md:min-h-8 text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current">
                          {lead.phone}
                        </ExternalLink>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-3 text-muted" data-label={t("outreach.columns.instagram")} data-empty={instagramHandle(lead.instagram) ? undefined : ""}>
                      {instagramHandle(lead.instagram) ? (
                        <ExternalLink
                          dir="ltr"
                          href={instagramUrl(lead.instagram)}
                          newTab
                          className="inline-flex items-center min-h-touch md:min-h-8 text-primary underline decoration-[1.5px] underline-offset-[5px] decoration-primary/35 hover:decoration-current"
                        >
                          @{instagramHandle(lead.instagram)}
                        </ExternalLink>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-3" data-label={t("outreach.columns.status")}>
                      <Select inline size="xs"
                        value={lead.status}
                        onChange={(e) => handleStatusChange(lead.id, e.target.value)}
                        disabled={isBusy(`status:${lead.id}`)}
                        aria-label={t("outreach.columns.status")}
                        data-testid={`status-select-${lead.id}`}
                      >
                        {STATUS_ORDER.map((s) => (
                          <option key={s} value={s}>
                            {t(`outreach.status.${s}`)}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="px-3 py-3" data-cell="actions">
                      <div className="flex flex-wrap gap-1.5">
                        <Button variant="primary" size="sm"
                          type="button"
                          className="whitespace-nowrap"
                          onClick={() => handleMintToken(lead.id)}
                          busy={isBusy(`mint:${lead.id}`)}
                          title={t("outreach.actions.prefill_title")}
                          aria-label={`${t("outreach.actions.prefill")}: ${lead.name}`}
                        >
                          {t("outreach.actions.prefill")}
                        </Button>
                        {lead.phone && (
                          <Button
                            type="button"
                            onClick={() => setWaLeadId(lead.id)}
                            variant="outlined" size="sm"
                          >
                            {t("outreach.actions.whatsapp")}
                          </Button>
                        )}
                        {/* MEH-2633 (Sapir 04/11): the control is shown for
                            every suggestion-sourced lead, disabled with the
                            reason rather than hidden — a missing button tells
                            an admin nothing. */}
                        {isSuggestion(lead) && (
                          <ThankSuggesterCell
                            lead={lead}
                            locale={locale}
                            t={t}
                            onThank={handleThankSuggester}
                            busy={isBusy(`thank:${lead.id}`)}
                          />
                        )}
                        <Pressable
                          type="button"
                          onClick={() => ask({ title: tAsk("lead.title", { name: lead.name }), body: tAsk("no_restore"), confirm: tAsk("lead.confirm"), run: () => handleDelete(lead.id) })}
                          busy={isBusy(`delete:${lead.id}`)}
                          aria-label={`${t("outreach.actions.delete")}: ${lead.name}`}
                          className="inline-flex min-h-touch items-center rounded-full px-3 text-sm font-medium text-danger-600 hover:bg-danger-50"
                        >
                          {t("outreach.actions.delete")}
                        </Pressable>
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
      </DataTable>

      {!loading && !loadError && totalPages > 1 && (
        <Pagination
          page={safePage}
          totalPages={totalPages}
          onChange={(n) => {
            setPage(n);
            window.scrollTo({ top: 0 });
          }}
        />
      )}

      {addOpen && (
        <AddLeadModal
          onClose={() => setAddOpen(false)}
          onCreated={() => {
            setAddOpen(false);
            load();
          }}
        />
      )}
      {scriptOpen && <ScriptModal onClose={() => setScriptOpen(false)} />}
      {activeWaLead && (
        <WhatsAppModal
          lead={activeWaLead}
          onClose={() => setWaLeadId(null)}
          onPrefillMinted={(updated) =>
            setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)))
          }
        />
      )}
    </div>
  );
}

/**
 * MEH-2633: which of the four thank-suggester rules blocks the action, or null
 * when it is available.
 *
 * The ORDER is not cosmetic — it is the same order
 * admin_outreach.thank_suggester raises its four 409s (no email -> no opt-in ->
 * already thanked -> not registered). A lead can fail more than one rule at
 * once, so a different order here would show a tooltip naming a reason the
 * server would not have given. Change one side and you must change the other.
 */
function thankBlockedReason(lead) {
  if (!lead.suggested_by_email) return "no_email";
  if (!lead.suggester_wants_update) return "no_update_request";
  if (lead.suggester_thanked_at) return "already_sent";
  if (lead.status !== "registered") return "not_registered";
  return null;
}

/** A lead the thank control is meaningful for: it came from a suggestion. */
function isSuggestion(lead) {
  return Boolean(
    lead.source === "community" || lead.suggested_by_email || lead.suggested_by_name
  );
}

/**
 * MEH-2633 thank control. Enabled only when every rule passes; otherwise
 * disabled WITH the reason, per Sapir's 04/11 ruling.
 *
 * The tooltip rides a wrapping <span>, not the button: `title` on a disabled
 * button is unreliable (Safari suppresses its pointer events). The same text
 * is also in an sr-only span the button points at with aria-describedby, so a
 * screen-reader user gets the reason a sighted user gets from the hover — a
 * title attribute alone reaches neither keyboard nor AT users.
 */
function ThankSuggesterCell({ lead, locale, t, onThank, busy }) {
  const thankedDate = lead.suggester_thanked_at
    ? formatDate(lead.suggester_thanked_at, locale)
    : null;
  const reason = thankBlockedReason(lead);

  if (!reason) {
    return (
      <Button
        type="button"
        onClick={() => onThank(lead.id)}
        busy={busy}
        data-testid={`thank-suggester-${lead.id}`}
        variant="outlined" size="sm"
      >
        {t("outreach.thank_suggester")}
      </Button>
    );
  }

  const tip = t(`outreach.thank_disabled.${reason}`, { date: thankedDate ?? "" });
  const tipId = `thank-reason-${lead.id}`;
  return (
    <span className="inline-flex items-center gap-1.5" title={tip}>
      <Button
        type="button"
        disabled
        aria-describedby={tipId}
        data-testid={`thank-suggester-${lead.id}`}
        variant="outlined" size="sm"
      >
        {t("outreach.thank_suggester")}
      </Button>
      <span id={tipId} className="sr-only" data-testid={`thank-reason-${lead.id}`}>
        {tip}
      </span>
      {thankedDate && (
        <span className="text-xs text-muted" data-testid={`thanked-at-${lead.id}`}>
          {thankedDate}
        </span>
      )}
    </span>
  );
}

function StatusChip({ id, label, count, active, onClick }) {
  return (
    <Pressable
      type="button"
      onClick={onClick}
      aria-pressed={active}
      data-testid={`outreach-chip-${id}`}
      className={`inline-flex items-center gap-2 min-h-touch px-4 rounded-full border text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        active
          ? "bg-primary text-white border-primary"
          : "bg-surface text-text border-border hover:border-primary/40"
      }`}
    >
      {label}
      <span className={`numeric text-xs font-bold ${active ? "text-white" : "text-fg-muted"}`}>
        {/* Unknown yet is not zero: a digit-wide space holds the place (MEH-3068). */}
        {count ?? "\u2007"}
      </span>
    </Pressable>
  );
}

function AddLeadModal({ onClose, onCreated }) {
  const t = useTranslations("admin");
  const [form, setForm, forgetForm] = useKeptDraft("outreach-lead", {
    name: "",
    phone: "",
    instagram: "",
    website: "",
    city: "",
    category: "",
    notes: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) {
      setError(t("outreach.modal_add.name_required"));
      return;
    }
    setSaving(true);
    try {
      await api.post("/admin/outreach", form);
      forgetForm();
      showToast.success(t("outreach.toasts.lead_added"));
      onCreated();
    } catch (err) {
      const detail = err?.response?.data?.detail;
      if (detail?.error === "duplicate_lead") {
        setError(detail.message || t("outreach.toasts.duplicate"));
      } else {
        setError(detailToMessage(detail) || t("outreach.toasts.generic_error"));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog mobileSheet
      as="form"
      labelledBy="outreach-add-title"
      dismissible={!saving}
      onClose={onClose}
      onSubmit={handleSubmit}
      className="space-y-3"
    >
        <Heading level={2} size={3} id="outreach-add-title">{t("outreach.modal_add.title")}</Heading>
        {/* MEH-1128 Wave C: label-less ui/Input — placeholder-only parity
            with the old inputs (no labels invented; notes textarea stays). */}
        <Input
          placeholder={t("outreach.modal_add.name_placeholder")}
          aria-label={t("outreach.modal_add.name_placeholder")}
          value={form.name}
          {...serverTextLimit(SHARED.field_max.OutreachLeadCreate.name)}
          onChange={set("name")}
          required
        />
        <div className="grid grid-cols-2 gap-2">
          <Input
            placeholder={t("outreach.modal_add.city_placeholder")}
          aria-label={t("outreach.modal_add.city_placeholder")}
            value={form.city}
            {...serverTextLimit(SHARED.field_max.OutreachLeadCreate.city)}
            onChange={set("city")}
          />
          <Input
            placeholder={t("outreach.modal_add.category_placeholder")}
          aria-label={t("outreach.modal_add.category_placeholder")}
            value={form.category}
            {...serverTextLimit(SHARED.field_max.OutreachLeadCreate.category)}
            onChange={set("category")}
          />
        </div>
        <Input
          type="tel"
          placeholder={t("outreach.modal_add.phone_placeholder")}
          aria-label={t("outreach.modal_add.phone_placeholder")}
          value={form.phone}
          onChange={set("phone")}
          dir="ltr"
        />
        <Input
          placeholder={t("outreach.modal_add.instagram_placeholder")}
          aria-label={t("outreach.modal_add.instagram_placeholder")}
          value={form.instagram}
          onChange={set("instagram")}
          dir="ltr"
        />
        <Input
          placeholder={t("outreach.modal_add.website_placeholder")}
          aria-label={t("outreach.modal_add.website_placeholder")}
          value={form.website}
          {...serverTextLimit(SHARED.field_max.OutreachLeadCreate.website)}
          onChange={set("website")}
          dir="ltr"
        />
        <Textarea inline size="sm"
          placeholder={t("outreach.modal_add.notes_placeholder")}
          aria-label={t("outreach.modal_add.notes_placeholder")}
          value={form.notes}
          {...serverTextLimit(SHARED.field_max.OutreachLeadCreate.notes)}
          onChange={set("notes")}
          rows={2}
          className="w-full"
        />
        {error && <InlineMessage>{error}</InlineMessage>}
        <ActionRow>
          <Button
            type="submit"
            disabled={saving}
            variant="primary" size="sm"
          >
            {saving ? t("outreach.modal_add.submit_saving") : t("outreach.modal_add.submit")}
          </Button>
          <Button
            type="button"
            onClick={() => { forgetForm(); onClose(); }}
            variant="outlined" size="sm"
          >
            {t("common.cancel")}
          </Button>
        </ActionRow>
    </Dialog>
  );
}

function ScriptModal({ onClose }) {
  const t = useTranslations("admin");
  return (
    <Dialog labelledBy="outreach-script-title" size="lg" onClose={onClose}>
        <Heading level={2} size={3} id="outreach-script-title" className="mb-3 inline-flex items-center gap-2">
          <Phone size={20} className="text-primary" aria-hidden="true" />
          {t("outreach.modal_script.title")}
        </Heading>
        <pre className="whitespace-pre-wrap text-sm text-text font-body-md leading-relaxed">
          {t("outreach.call_script")}
        </pre>
        <Button
          type="button"
          onClick={onClose}
          variant="outlined" size="sm" className="mt-4 w-full"
        >
          {t("outreach.modal_script.close")}
        </Button>
    </Dialog>
  );
}

/**
 * MEH-4467: a link that ended, or ends before she is likely to open it, opens
 * a sign-up page with nothing filled in. The server gives a link 30 days.
 */
const MIN_LINK_LIFE_MS = 7 * 24 * 60 * 60 * 1000;
/** @param {{ prefill_token?: string|null, prefill_token_expires_at?: string|null }} lead @param {number} now */
const linkStillGood = (lead, now) =>
  Boolean(lead.prefill_token) && Date.parse(lead.prefill_token_expires_at ?? "") - now >= MIN_LINK_LIFE_MS;

function WhatsAppModal({ lead, onClose, onPrefillMinted }) {
  const t = useTranslations("admin");
  const { run, isBusy } = useAdminAction();
  const busy = isBusy("link");
  // What the preview shows: «…» in place of a link that send will replace.
  const goodLink = linkStillGood(lead, useNow().getTime());
  const shownLead = goodLink ? lead : { ...lead, prefill_token: null };
  // One at a time for all the buttons here: every request makes a new link and
  // cancels the one before it.
  const send = (fn) => run("link", fn, t("outreach.toasts.prefill_failed"));

  const ensureToken = async () => {
    // eslint-disable-next-line react-hooks/purity -- runs on a press, never while rendering
    if (linkStillGood(lead, Date.now())) return lead;
    const r = await api.post(`/admin/outreach/${lead.id}/prefill-token`);
    onPrefillMinted(r.data);
    return r.data;
  };

  // MEH-475: t.raw() keeps literal {name}/{prefillUrl} for replaceAll. The
  // preview uses it too, before the link exists: the token is minted on send.
  const fillTemplate = (tpl, target) =>
    t.raw(`outreach.wa_templates.${tpl.key}_body`)
      .replaceAll("{name}", target.name)
      .replaceAll(
        "{prefillUrl}",
        `${publicOrigin()}/register/producer?prefill=${target.prefill_token || "…"}`
      );

  const openTemplate = (tpl) => send(async () => {
    const fresh = await ensureToken();
    const body = fillTemplate(tpl, fresh);
    const phone = normalizePhone(fresh.phone);
    window.open(getWhatsAppHref(phone, body), "_blank", "noopener,noreferrer");
    onClose();
  });

  const copyTemplate = (tpl) => send(async () => {
    const fresh = await ensureToken();
    const body = fillTemplate(tpl, fresh);
    if (await copyText(body)) showToast.success(t("outreach.toasts.copied"));
    else showToast.error(t("outreach.toasts.copy_failed"));
  });

  return (
    <Dialog labelledBy="outreach-whatsapp-title" size="lg" onClose={onClose} className="space-y-4">
        <Heading level={2} size={3} id="outreach-whatsapp-title">
          {t("outreach.modal_wa.title", { name: lead.name })}
        </Heading>
        {busy && !goodLink && (
          <p className="text-sm text-fg-muted">{t("outreach.modal_wa.preparing")}</p>
        )}
        {WA_TEMPLATE_KEYS.map((tpl) => (
          <div
            key={tpl.key}
            className="border border-border rounded-md p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-3">
              <Heading level={3} size={4} className="grow basis-24">{t(`outreach.wa_templates.${tpl.key}_title`)}</Heading>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  busy={busy}
                  onClick={() => copyTemplate(tpl)}
                  variant="outlined" size="sm"
                >
                  {t("producers.claim.copy")}
                </Button>
                <Pressable
                  type="button"
                  busy={busy}
                  onClick={() => openTemplate(tpl)}
                  className="btn-whatsapp inline-flex min-h-touch items-center justify-center rounded-full px-4 text-sm font-medium"
                >
                  {t("outreach.modal_wa.open")}
                </Pressable>
              </div>
            </div>
            <p className="text-sm text-text whitespace-pre-wrap break-words leading-relaxed">
              {fillTemplate(tpl, shownLead)}
            </p>
          </div>
        ))}
        <Button
          type="button"
          onClick={onClose}
          variant="outlined" size="sm" className="w-full"
        >
          {t("outreach.modal_wa.close")}
        </Button>
    </Dialog>
  );
}
