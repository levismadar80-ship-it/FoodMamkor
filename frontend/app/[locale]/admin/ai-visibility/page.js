// @ts-check
"use client";

/**
 * Module:   admin/ai-visibility/page
 * Purpose:  AI-visibility test — start a run for up to 10 businesses (by
 *           their page address, the part after the site's domain) and
 *           follow it: status, the mention rate per model, and the month's
 *           calls against the hard limits.
 * Touches:  GET/POST /admin/ai-visibility/runs (backend
 *           routers/admin_ai_visibility.py). A run takes ~30 minutes in the
 *           background; refresh to follow it.
 * Does NOT: show anything to the businesses: the result appears on each
 *           tested owner's insights page (AiVisibilityCard).
 * History:  AI-visibility test for 10 businesses (Sapir, 13/12/2026: «לפתוח»).
 */

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { z } from "zod";
import api from "@/lib/api";
import { formatDate } from "@/lib/format-date";
import { showToast } from "@/lib/toast";
import { showErrorToast } from "@/lib/errors";
import Button from "@/components/ui/Button";
import Box from "@/components/ui/Box";
import Select from "@/components/ui/Select";
import Textarea from "@/components/ui/Textarea";
import AdminLoadError from "@/components/admin/AdminLoadError";
import PageTitle from "@/components/ui/PageTitle";
import { uiNames } from "@/components/ui/UiNames";

// How a run ended is seen before it is read.
const RUN_TONE = {
  running: "text-fg-muted",
  done: "text-primary font-medium",
  failed: "text-danger-700 font-medium",
};

const Count = z.number().int().nonnegative();
const Usage = z.object({
  day: Count,
  month: Count,
  day_limit: Count,
  month_limit: Count,
});
const Rate = z.object({ rate_pct: z.number() }).passthrough();
const Payload = z.object({
  usage: z.object({ gemini: Usage, claude: Usage }),
  models: z.array(z.string()),
  runs: z.array(
    z.object({
      id: z.string(),
      business: z.string(),
      status: z.string(),
      answers: Count,
      gemini_calls: Count,
      claude_calls: Count,
      models: z.record(z.string(), Rate).catch({}),
      error: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
});

// The names a person reads, in Latin script on every screen (review item 8).
const MODEL_NAMES = /** @type {const} */ ({ gemini: "Gemini", claude: "Claude" });
// run.error values the runner writes; anything else is an unexpected failure.
const KNOWN_ERRORS = { interrupted: "interrupted", "no answers": "no_answers" };

/**
 * The models a run actually asked (calls > 0), each with its mention rate
 * when it answered at all. A model that was left out is not named.
 * @param {{ gemini_calls: number, claude_calls: number, models?: Record<string, { rate_pct: number }> }} run
 */
function modelLines(run) {
  const models = run.models ?? /** @type {Record<string, { rate_pct: number }>} */ ({});
  return /** @type {const} */ (["gemini", "claude"]).flatMap((name) => {
    const calls = name === "gemini" ? run.gemini_calls : run.claude_calls;
    if (calls === 0) return [];
    const pct = Object.hasOwn(models, name) ? models[name].rate_pct : null; // eslint-disable-line security/detect-object-injection -- fixed model names
    return [{ name, model: MODEL_NAMES[name], calls, pct }]; // eslint-disable-line security/detect-object-injection -- fixed model names
  });
}

/**
 * The connected models with no question left, and which limit stopped them. The
 * month wins when both are used up, as in the runner's limit_hit: a day's wait
 * does not help.
 * @param {z.infer<typeof Payload>} data
 */
function limitsReached({ models, usage }) {
  const rows = [
    { name: "gemini", model: MODEL_NAMES.gemini, use: usage.gemini },
    { name: "claude", model: MODEL_NAMES.claude, use: usage.claude },
  ];
  return rows.flatMap(({ name, model, use }) => {
    if (!models.includes(name)) return [];
    if (use.month >= use.month_limit) return [{ name, model, limit: "month" }];
    return use.day >= use.day_limit ? [{ name, model, limit: "day" }] : [];
  });
}

/** @param {string | null} error */
const errorKey = (error) =>
  error === null ? null : Object.hasOwn(KNOWN_ERRORS, error) ? KNOWN_ERRORS[error] : "other"; // eslint-disable-line security/detect-object-injection -- own keys only

export default function AdminAiVisibilityPage() {
  const t = useTranslations("admin.ai_visibility");
  const locale = useLocale();
  const tError = useTranslations("error");
  const [data, setData] = useState(
    /** @type {z.infer<typeof Payload> | null} */ (null),
  );
  const [slugs, setSlugs] = useState("");
  const [repeats, setRepeats] = useState(2);
  const [busy, setBusy] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    api
      .get("/admin/ai-visibility/runs")
      .then((r) => {
        const parsed = Payload.safeParse(r.data); // rule 19
        if (!parsed.success) throw new Error("bad ai-visibility payload");
        setData(parsed.data);
        setLoadFailed(false);
      })
      .catch(() => setLoadFailed(true));
  }, []);

  useEffect(load, [load]);

  const start = async () => {
    const list = slugs.split(/[\s,]+/).filter(Boolean);
    if (list.length === 0) return;
    setBusy(true);
    try {
      const { data: started } = await api.post("/admin/ai-visibility/runs", {
        slugs: list,
        repeats,
      });
      // One model over its limit: the run goes ahead with the other (item 5).
      const skipped = Array.isArray(started?.skipped) ? started.skipped[0] : null;
      if (skipped && Array.isArray(started.models) && started.models.length > 0) {
        showToast.info(
          t("started_partial", {
            ran: started.models.map((m) => MODEL_NAMES[m] ?? m).join(", "), // eslint-disable-line security/detect-object-injection -- fixed model names
            skipped: MODEL_NAMES[skipped.model] ?? skipped.model,
            limit: skipped.limit === "day" ? "day" : "month",
          }),
        );
      } else {
        showToast.success(t("started"));
      }
      load();
    } catch (error) {
      showErrorToast(error, tError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      <PageTitle kind="tool">{t("title")}</PageTitle>
      <p className="text-sm text-fg-muted">{t("intro")}</p>

      <section className="space-y-3">
        <Textarea
          label={t("slugs_label")}
          rows={3}
          dir="ltr"
          placeholder={t("slugs_placeholder")}
          value={slugs}
          onChange={(e) => setSlugs(e.target.value)}
        />
        <Select
          label={t("repeats_label")}
          value={repeats}
          onChange={(e) => setRepeats(Number(e.target.value))}
        >
          {[1, 2, 3].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </Select>
        {/* Above the button: a check that cannot run is said before the press. */}
        {(data ? limitsReached(data) : []).map(({ name, model, limit }) => (
          <p key={name} className="text-sm font-semibold" data-testid={`ai-visibility-limit-${name}`}>
            {t("limit_reached", { model, limit })}
          </p>
        ))}
        <Button
          type="button"
          variant="primary"
          size="sm"
          busy={busy} disabled={!slugs.trim()}
          onClick={start}
          className="w-full sm:w-auto"
        >
          {t("start")}
        </Button>
      </section>

      {loadFailed ? (
        <AdminLoadError testId="ai-visibility-load-error" message={t("load_error")} onRetry={() => { setLoadFailed(false); load(); }} />
      ) : null}

      {data ? (
        <section className="space-y-2" data-testid="ai-visibility-usage">
          <p className="text-sm" data-testid="ai-visibility-usage-month">
            {t("usage_month", {
              gemini: data.usage.gemini.month,
              gemini_limit: data.usage.gemini.month_limit,
              claude: data.usage.claude.month,
              claude_limit: data.usage.claude.month_limit,
            })}
          </p>
          <p className="text-sm" data-testid="ai-visibility-usage-day">
            {t("usage_day", {
              gemini: data.usage.gemini.day,
              gemini_limit: data.usage.gemini.day_limit,
              claude: data.usage.claude.day,
              claude_limit: data.usage.claude.day_limit,
            })}
          </p>
          {data.models.length === 0 ? (
            <p className="text-sm text-danger-700">{t("no_keys")}</p>
          ) : null}
          {data.runs.length === 0 && <p className="text-sm">{t("empty")}</p>}
          <ul className="space-y-2">
            {data.runs.map((run) => (
              <Box as="li"
                key={run.id}
                className="p-3 text-sm"
                data-testid="ai-visibility-run"
              >
                <p className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-semibold">{run.business}</span>
                  <span className="text-xs text-fg-muted">{formatDate(run.created_at, locale)}</span>
                </p>
                <p className={RUN_TONE[run.status] ?? RUN_TONE.running} data-testid="ai-visibility-run-status">
                  {t(
                    `status.${run.status in RUN_TONE ? run.status : "running"}`,
                  )}
                </p>
                <ul className="text-fg-muted">
                  {/* The rates are worked out when a run ends well. A run in
                      progress, or one that broke off, has none: that is not
                      «no answers». */}
                  {(run.status === "done" || run.error === "no answers" ? modelLines(run) : []).map((line) => (
                    <li key={line.name} data-testid={`ai-visibility-run-${line.name}`}>
                      {line.pct === null
                        ? t("model_line_no_answers", { model: line.model, calls: line.calls })
                        : t("model_line", { model: line.model, calls: line.calls, pct: line.pct })}
                    </li>
                  ))}
                </ul>
                {run.status === "failed" && errorKey(run.error) ? (
                  <p className="text-fg-muted">{uiNames(t(`error.${errorKey(run.error)}`))}</p>
                ) : null}
              </Box>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
