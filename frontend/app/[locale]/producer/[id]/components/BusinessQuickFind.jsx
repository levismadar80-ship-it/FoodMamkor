// @ts-check
"use client";

import { useState } from "react";
import { MagnifyingGlass, Sparkle, X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import IconButton from "@/components/ui/IconButton";
import { matchBusinessFind } from "@/lib/business-find-keywords";
export { matchBusinessFind } from "@/lib/business-find-keywords";

export default function BusinessQuickFind({ producer, onProduct, onAsk, prompts, flags, searchSite, onSection }) {
  const t = useTranslations("chat.business");
  const tRoot = useTranslations();
  const [query, setQuery] = useState("");
  const [engaged, setEngaged] = useState(Boolean(searchSite));
  const label = t("find_label");
  const scopedLabel = producer.name?.trim() ? t("find_at", { name: producer.name }) : label;
  const topics = [
    flags.delivery && { id: "section-delivery", label: t("find_delivery"), terms: [
      ...(producer.offers_delivery === true ? [
        "משלוח", "משלוחים", "delivery",
        ...((producer.delivery_areas ?? []).filter((area) => area?.city).map((area) => `משלוח ${area.city}`)),
      ] : []),
      ...(producer.pickup_points ? ["איסוף", "איסוף עצמי", "pickup"] : []),
    ] },
    flags.location && { id: "section-location", label: t("find_location"), terms: [t("find_location"), producer.city] },
    flags.hours && { id: "section-business-hours", label: t("find_hours"), terms: [t("find_hours"), "שעות פתיחה", "opening hours"] },
    flags.products && { id: "section-products", label: t("find_products"), terms: [t("find_products")] },
    flags.about && { id: "section-bio", label: t("find_about"), terms: [t("find_about")] },
  ].filter(Boolean);
  const results = matchBusinessFind(query, producer.products ?? [], topics);
  const typed = query.trim();
  const multiple = results.products.length + results.topics.length;
  const openProduct = (product) => {
    setEngaged(false);
    onProduct(product);
  };
  const openTopic = (topic) => {
    setEngaged(false);
    if (onSection) onSection(topic.id);
    else document.getElementById(topic.id)?.scrollIntoView({ block: "start" });
  };
  const ask = (question) => {
    setEngaged(false);
    onAsk(question);
  };
  return (
    <form role="search" aria-label={scopedLabel} data-testid="business-quick-find"
      className={searchSite ? "relative min-w-0" : "relative max-w-lg my-5"}
      onFocus={() => setEngaged(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setEngaged(false); }}
      onKeyDown={(event) => { if (!searchSite && event.key === "Escape") { setEngaged(false); event.stopPropagation(); } }}
      onSubmit={(event) => {
        event.preventDefault();
        setEngaged(true);
        if (!typed || multiple !== 1) return;
        if (results.products[0]) openProduct(results.products[0]);
        else if (results.topics[0]) openTopic(results.topics[0]);
      }}>
      {searchSite && (
        <p className="mb-2 break-words text-sm font-semibold text-fg-muted" data-testid="business-find-scope">
          {scopedLabel}
        </p>
      )}
      <div className="flex min-h-touch items-center gap-2 rounded-lg border border-border bg-surface-card px-3 focus-within:border-primary focus-within:ring-1 focus-within:ring-primary">
        <MagnifyingGlass size={18} className="shrink-0 text-primary" aria-hidden="true" />
        <input type="search" aria-label={searchSite ? scopedLabel : label} placeholder={searchSite ? tRoot("nav.search_label") : label} data-autofocus={searchSite ? "" : undefined}
          data-testid="business-find-input" value={query} maxLength={500} autoComplete="off" enterKeyHint="search"
          onChange={(event) => { setQuery(event.target.value); setEngaged(true); }}
          className="min-w-0 flex-1 bg-transparent py-2 text-base text-text focus:outline-none [&::-webkit-search-cancel-button]:hidden" />
        {typed && <IconButton type="button" onClick={() => { setQuery(""); setEngaged(true); }}
          label={tRoot("producer.detail.sections.products.search_clear")} className="grid size-10 shrink-0 place-items-center text-fg-muted">
          <X size={15} aria-hidden="true" />
        </IconButton>}
      </div>
      {engaged && (
        <div data-testid="business-find-results" className="mt-1 rounded-lg border border-border bg-surface-card px-3 shadow-sm">
          {typed && multiple === 0 && (
            <p role="status" className="py-2 text-sm text-fg-muted">{t("find_no_results")}</p>
          )}
          {multiple > 0 && <ul className="max-h-48 divide-y divide-border overflow-auto">
            {results.products.map((item) => <li key={item.id}>
              <Pressable type="button" onClick={() => openProduct(item)}
                className="w-full min-h-touch py-2 text-start text-sm font-semibold text-text hover:text-primary">{item.name}</Pressable>
            </li>)}
            {results.topics.map((topic) => <li key={topic.id}>
              <Pressable type="button" onClick={() => openTopic(topic)}
                className="w-full min-h-touch py-2 text-start text-sm font-medium text-primary">{topic.label}</Pressable>
            </li>)}
          </ul>}
          {!searchSite && !typed && prompts.length > 0 && (
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {prompts.map(({ id, values }) => {
                const question = t(`prompts.${id}`, values);
                return <li key={id}><Pressable type="button" onClick={() => ask(question)}
                  className="min-h-touch text-xs text-primary underline-offset-4 hover:underline">{question}</Pressable></li>;
              })}
            </ul>
          )}
          {(!searchSite || (typed && multiple === 0)) && <Pressable type="button" onClick={() => ask(typed || undefined)} data-testid="business-find-ask" aria-haspopup="dialog"
            className="inline-flex min-h-touch items-center gap-1.5 text-sm text-primary underline-offset-4 hover:underline">
            <Sparkle size={15} aria-hidden="true" /> {t("find_ask")}
          </Pressable>}
        </div>
      )}
      {searchSite && <Pressable type="button" onClick={() => searchSite(typed)}
        className="min-h-touch text-sm text-primary underline underline-offset-4" data-testid="business-find-global">
        {t("find_global")}
      </Pressable>}
    </form>
  );
}
