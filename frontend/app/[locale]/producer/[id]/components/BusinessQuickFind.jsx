// @ts-check
"use client";

import { useId, useState } from "react";
import { MagnifyingGlass, Sparkle, X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import Dialog from "@/components/ui/Dialog";
import Pressable from "@/components/ui/Pressable";
import IconButton from "@/components/ui/IconButton";
import { useMobileDiscoveryToolbar } from "@/lib/mobile-discovery-toolbar";
import { nameMatches } from "@/lib/name-matches";

/** Deterministic matches only. Submitting a search never calls the assistant. */
export function matchBusinessFind(query, products, topics) {
  const term = query.trim();
  if (!term) return { products: [], topics };
  return {
    products: products.filter((item) => [item.name, item.description].some((value) => nameMatches(value, term))).slice(0, 8),
    topics: topics.filter((topic) => topic.terms.some((value) => nameMatches(value, term))),
  };
}

export default function BusinessQuickFind({ producer, onProduct, onAsk, prompts, flags }) {
  const t = useTranslations("chat.business");
  const tRoot = useTranslations();
  const pathname = usePathname();
  const headingId = useId();
  // Wrapper preserves the callback as a value instead of a React updater.
  const [session, setSession] = useState(/** @type {{ openGlobal?: () => void } | null} */ (null));
  const [query, setQuery] = useState("");
  const label = t("find_label");
  const connected = useMobileDiscoveryToolbar({
    route: pathname ?? "",
    enabled: !!pathname,
    searchLabel: label,
    onOpenScopedSearch: (openGlobal) => setSession({ openGlobal }),
  });
  const close = () => setSession(null);
  const next = (action) => {
    close();
    requestAnimationFrame(action);
  };
  const topics = [
    flags.delivery && { id: "section-delivery", label: t("find_delivery"), terms: [t("find_delivery"), ...((producer.delivery_areas ?? []).map((area) => area.city))] },
    flags.location && { id: "section-location", label: t("find_location"), terms: [t("find_location"), producer.city, producer.address, t("find_hours")] },
    flags.products && { id: "section-products", label: t("find_products"), terms: [t("find_products")] },
    flags.about && { id: "section-bio", label: t("find_about"), terms: [t("find_about"), producer.description] },
  ].filter(Boolean);
  const results = matchBusinessFind(query, producer.products ?? [], topics);
  const typed = query.trim();
  const ask = (question) => next(() => onAsk(question));
  return (
    <>
      {!connected && <Pressable type="button" onClick={(event) => { event.currentTarget.focus(); setSession({}); }}
        className="mt-4 inline-flex min-h-touch items-center gap-2 text-sm font-medium text-primary">
        <MagnifyingGlass size={18} aria-hidden="true" /> {label}
      </Pressable>}
      {session && <Dialog open mobileSheet labelledBy={headingId} testId="business-quick-find" onClose={close}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 id={headingId} className="text-lg font-semibold text-text">{label}</h2>
            <p className="mb-3 text-sm text-fg-muted">{producer.name}</p>
          </div>
          <IconButton type="button" onClick={close} label={tRoot("modals.location.close_aria")} className="grid size-11 shrink-0 place-items-center rounded-full text-text">
            <X size={20} aria-hidden="true" />
          </IconButton>
        </div>
        <div className="flex min-h-touch items-center gap-2 rounded-full border border-border bg-surface-card px-3 focus-within:border-primary">
          <MagnifyingGlass size={18} className="shrink-0 text-primary" aria-hidden="true" />
          <input type="search" data-autofocus aria-label={label} placeholder={t("find_placeholder")}
            data-testid="business-find-input" value={query} maxLength={500} autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-0 flex-1 bg-transparent py-2.5 text-base text-text focus:outline-none" />
        </div>
        {typed && results.products.length === 0 && results.topics.length === 0 && (
          <p role="status" className="py-4 text-sm text-fg-muted">{t("find_no_results")}</p>
        )}
        <ul className="mt-3 divide-y divide-border">
          {results.products.map((item) => <li key={item.id}>
            <Pressable type="button" onClick={() => next(() => onProduct(item))}
              className="w-full min-h-touch py-2 text-start text-sm font-semibold text-text hover:text-primary">{item.name}</Pressable>
          </li>)}
          {results.topics.map((topic) => <li key={topic.id}>
            <Pressable type="button" onClick={() => next(() => document.getElementById(topic.id)?.scrollIntoView({ block: "start" }))}
              className="w-full min-h-touch py-2 text-start text-sm font-medium text-primary">{topic.label}</Pressable>
          </li>)}
        </ul>
        {!typed && prompts.length > 0 && <ul className="my-3 flex flex-wrap gap-2">
          {prompts.map(({ id, values }) => {
            const question = t(`prompts.${id}`, values);
            return <li key={id}><Pressable type="button" onClick={() => ask(question)}
              className="min-h-touch rounded-full border border-border px-3 text-sm text-primary">{question}</Pressable></li>;
          })}
        </ul>}
        <Pressable type="button" onClick={() => ask(typed || undefined)}
          data-testid="business-find-ask" className="mt-3 inline-flex min-h-touch items-center gap-2 rounded-full border border-primary px-3 text-sm font-semibold text-primary">
          <Sparkle size={18} weight="fill" aria-hidden="true" /> {t("find_ask")}
        </Pressable>
        <div className="mt-2 border-t border-border">
          {session.openGlobal
            ? <Pressable type="button" onClick={() => next(session.openGlobal)}
              className="min-h-touch text-sm text-primary underline underline-offset-4">{t("find_global")}</Pressable>
            : <Link href="/producers" className="inline-flex min-h-touch items-center text-sm text-primary underline underline-offset-4">{t("find_global")}</Link>}
        </div>
      </Dialog>}
    </>
  );
}
