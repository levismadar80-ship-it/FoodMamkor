// @ts-check
"use client";

/**
 * Module:   admin/copy/CopyScreenClient
 * Purpose:  MEH-3672 (item 6 of MEH-3652). Every string in he.json: closed
 *           one-line groups, 20 a page, each saying inside which screens read
 *           it. A search (text or key) or a screen filter lists the matching
 *           strings themselves, 20 a page (Sapir 23/12).
 * Does NOT: edit copy — the text lives in frontend/messages/he.json and is
 *           changed in code. It does not fetch: the page passes the messages
 *           and the generated index in.
 * Related:  copy-filter.js (the filtering), scripts/build-copy-screens.mjs
 *           (where the screen list comes from).
 * History:  MEH-3672 (creation).
 */

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react";
import AdminPaged, { AdminPagedList, PagedRange } from "@/components/admin/AdminPaged";
import { usePaged } from "@/lib/use-paged";
import Input from "@/components/ui/Input";
import { surfaceLook } from "@/components/ui/surface-look";
import Select from "@/components/ui/Select";
import EmptyState from "@/components/ui/EmptyState";
import { filterCopy } from "./copy-filter";
import PageTitle from "@/components/ui/PageTitle";

const SCREENS_SHOWN = 6;

/** @param {{ screens: string[], all: number }} props */
function ScreensLine({ screens, all }) {
  const t = useTranslations("admin.copy");
  if (screens.length === 0) return <span>{t("no_screen")}</span>;
  if (screens.length === all) return <span>{t("every_screen")}</span>;
  const head = screens.slice(0, SCREENS_SHOWN).join(" · ");
  const more = screens.length - SCREENS_SHOWN;
  return (
    <span>
      {t("shown_on")}{" "}
      <span dir="ltr" className="inline-block">
        {head}
      </span>
      {more > 0 && <> {t("more_screens", { count: more })}</>}
    </span>
  );
}

/** @param {{ rows: { key: string, value: string }[] }} props */
function CopyRows({ rows }) {
  return (
    <ul className="divide-y divide-border">
      {rows.map((r) => (
        <li key={r.key} className="px-4 py-2 flex flex-col gap-0.5" data-testid="copy-row">
          <span
            dir="ltr"
            className="font-mono text-xs text-muted [overflow-wrap:anywhere] text-end"
          >
            {r.key}
          </span>
          <span className="whitespace-pre-wrap break-words">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

/** @param {{ group: { name: string, screens: string[], rows: { key: string, value: string }[] }, all: number, startOpen: boolean }} props */
function GroupBlock({ group, all, startOpen }) {
  const t = useTranslations("admin.copy");
  // Rows are drawn only while the group is open.
  const [isOpen, setIsOpen] = useState(startOpen);
  const named = t.has(`names.${group.name}`);
  return (
    <details
      open={isOpen}
      onToggle={(e) =>
        setIsOpen(/** @type {HTMLDetailsElement} */ (e.currentTarget).open)
      }
      className="group"
      data-testid="copy-group"
    >
      <summary className="flex flex-wrap min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-2 [&::-webkit-details-marker]:hidden">
        <span
          // A screen name reads as text; a group with no name yet is a code key.
          dir={named ? undefined : "ltr"}
          className={`min-w-24 flex-1 text-sm font-semibold [overflow-wrap:anywhere] ${named ? "" : "text-end font-mono"}`}
        >
          {named ? t(`names.${group.name}`) : group.name}
        </span>
        <span className="ms-auto shrink-0 text-sm text-muted">
          {t("count", { count: group.rows.length })}
        </span>
        <CaretDown
          size={16}
          aria-hidden="true"
          className="shrink-0 text-fg-muted transition-transform group-open:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      {isOpen && (
        <div className="border-t border-border pb-3">
          <p className="px-4 py-2 text-xs text-muted">
            <ScreensLine screens={group.screens} all={all} />
          </p>
          <AdminPagedList rows={group.rows}>
            {(shown) => <CopyRows rows={shown} />}
          </AdminPagedList>
        </div>
      )}
    </details>
  );
}

/** @param {{ messages: Record<string, unknown>, index: { screens: string[], groups: Record<string, string[]> } }} props */
export default function CopyScreenClient({ messages, index }) {
  const t = useTranslations("admin.copy");
  const tCommon = useTranslations("admin.common");
  const [query, setQuery] = useState("");
  const [screen, setScreen] = useState("");
  const filtering = query.trim() !== "" || screen !== "";
  const { groups, total } = useMemo(
    () => filterCopy(messages, index, { query, screen }),
    [messages, index, query, screen],
  );
  // One pager for the screen: matching strings while filtering, else groups.
  const paging = usePaged(
    /** @type {any[]} */ (filtering ? groups.flatMap((g) => g.rows) : groups),
    `${screen}|${query.trim()}`,
  );
  const count = t("count", { count: total });
  const many = paging.totalPages > 1;

  return (
    <div className="space-y-5">
      <header className="space-y-1">
        <PageTitle kind="tool">{t("title")}</PageTitle>
        <p className="text-muted">{t("intro")}</p>
      </header>
      <div className="flex flex-col gap-3 md:flex-row">
        <Input
          type="search"
          size="sm"
          aria-label={t("search")}
          placeholder={t("search")}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="flex-1"
        />
        <Select
          size="sm"
          aria-label={t("all_screens")}
          value={screen}
          onChange={(e) => setScreen(e.target.value)}
        >
          <option value="">{t("all_screens")}</option>
          {index.screens.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
      </div>
      <p className="text-sm text-muted" aria-live="polite" data-testid="copy-count">
        {many && !filtering && (
          <>
            <PagedRange paging={paging} of={tCommon("range_total", { total: t("groups", { count: paging.total }) })} /> · {count}
          </>
        )}
        {many && filtering && (
          <PagedRange paging={paging} of={tCommon("range_total", { total: count })} />
        )}
        {!many && count}
      </p>
      {groups.length === 0 ? (
        <EmptyState headingLevel={2} size="sm" title={t("empty")} />
      ) : (
        <AdminPaged
          paging={paging}
          showRange={false}
          className={`${surfaceLook("white", "row")} divide-y divide-border overflow-hidden`}
        >
          {filtering ? (
            <CopyRows rows={/** @type {any[]} */ (paging.rows)} />
          ) : (
            /** @type {any[]} */ (paging.rows).map((g) => (
              <GroupBlock
                key={g.name}
                group={g}
                all={index.screens.length}
                startOpen={groups.length === 1}
              />
            ))
          )}
        </AdminPaged>
      )}
    </div>
  );
}
