// @ts-check
"use client";

/**
 * Module:   admin/ai-visibility/page
 * Purpose:  AI-visibility test — start a run for up to 10 businesses (by
 *           their page address, e.g. «dana» for mehamakor.co.il/dana) and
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
import { useTranslations } from "next-intl";
import { z } from "zod";
import api from "@/lib/api";
import { showToast } from "@/lib/toast";
import Button from "@/components/ui/Button";
import PageTitle from "@/components/ui/PageTitle";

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

/** @param {Record<string, { rate_pct: number }>} models @param {string} name */
const rateOf = (models, name) =>
  Object.hasOwn(models, name) ? `${models[name].rate_pct}%` : "—"; // eslint-disable-line security/detect-object-injection -- fixed model names

export default function AdminAiVisibilityPage() {
  const t = useTranslations("admin.ai_visibility");
  const [data, setData] = useState(
    /** @type {z.infer<typeof Payload> | null} */ (null),
  );
  const [slugs, setSlugs] = useState("");
  const [repeats, setRepeats] = useState(2);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api
      .get("/admin/ai-visibility/runs")
      .then((r) => {
        const parsed = Payload.safeParse(r.data); // rule 19
        if (!parsed.success) throw new Error("bad ai-visibility payload");
        setData(parsed.data);
      })
      .catch(() => showToast.error(t("load_error")));
  }, [t]);

  useEffect(load, [load]);

  const start = async () => {
    const list = slugs.split(/[\s,]+/).filter(Boolean);
    if (list.length === 0) return;
    setBusy(true);
    try {
      await api.post("/admin/ai-visibility/runs", { slugs: list, repeats });
      showToast.success(t("started"));
      load();
    } catch (error) {
      const detail = /** @type {any} */ (error)?.response?.data?.detail;
      showToast.error(typeof detail === "string" ? detail : t("start_error"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6" dir="rtl">
      <PageTitle kind="tool">{t("title")}</PageTitle>
      <p className="text-sm text-fg-muted">{t("intro")}</p>

      <section className="space-y-3">
        <label className="block text-sm font-semibold" htmlFor="ai-vis-slugs">
          {t("slugs_label")}
        </label>
        <textarea
          id="ai-vis-slugs"
          className="w-full rounded-md border border-border bg-surface p-2 text-sm"
          rows={3}
          dir="ltr"
          placeholder={t("slugs_placeholder")}
          value={slugs}
          onChange={(e) => setSlugs(e.target.value)}
        />
        <label
          className="flex items-center gap-2 text-sm"
          htmlFor="ai-vis-repeats"
        >
          {t("repeats_label")}
          <select
            id="ai-vis-repeats"
            className="rounded-md border border-border bg-surface p-1"
            value={repeats}
            onChange={(e) => setRepeats(Number(e.target.value))}
          >
            {[1, 2, 3].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={busy || !slugs.trim()}
          onClick={start}
        >
          {t("start")}
        </Button>
      </section>

      {data ? (
        <section className="space-y-2" data-testid="ai-visibility-usage">
          <p className="text-sm">
            {t("usage", {
              gemini: data.usage.gemini.month,
              gemini_limit: data.usage.gemini.month_limit,
              claude: data.usage.claude.month,
              claude_limit: data.usage.claude.month_limit,
            })}
          </p>
          {data.models.length === 0 ? (
            <p className="text-sm text-danger">{t("no_keys")}</p>
          ) : null}
          <ul className="space-y-2">
            {data.runs.map((run) => (
              <li
                key={run.id}
                className="rounded-md border border-border p-3 text-sm"
                data-testid="ai-visibility-run"
              >
                <p className="font-semibold">{run.business}</p>
                <p className="text-fg-muted">
                  {t(
                    `status.${run.status === "done" || run.status === "failed" ? run.status : "running"}`,
                  )}{" "}
                  ·{" "}
                  {t("rates", {
                    gemini: rateOf(run.models, "gemini"),
                    claude: rateOf(run.models, "claude"),
                  })}{" "}
                  ·{" "}
                  {t("calls", {
                    gemini: run.gemini_calls,
                    claude: run.claude_calls,
                  })}
                </p>
                {run.error ? <p className="text-danger">{run.error}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
