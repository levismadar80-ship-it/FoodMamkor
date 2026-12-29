// @ts-check
"use client";
/**
 * Module:   ProductGroupIconPicker
 * Purpose:  The icon beside a product group's name in the dashboard (MEH-3055,
 *           Sapir 28/12): a button that shows the icon the shop shows (a plus
 *           when the name matches none), and the full set it opens, with a
 *           search and «בלי אייקון» above it (Sapir 28/12).
 * Does NOT: save (ProductOrganizer does, with the groups) or match an icon to
 *           a name (lib/product-group-icons.js).
 *
 * Buttons with aria-pressed and not radios: a pick saves at once, and in a
 * radio group moving with the arrows would already pick (WAI-ARIA APG).
 * The search takes no focus on opening: on a phone the keyboard would cover
 * the icons.
 */
import { useState } from "react";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react";
import GroupIcon from "@/components/icons/GroupIcon";
import Button from "@/components/ui/Button";
import IconButton from "@/components/ui/IconButton";
import SmallTitle from "@/components/ui/SmallTitle";
import Input from "@/components/ui/Input";
import { NO_ICON, groupIcon, searchGroupIcons } from "@/lib/product-group-icons";

/** @typedef {{ id: string, name: string, icon?: string | null }} Group */
/** @typedef {(k: string, v?: any) => string} T */

const TILE = "inline-flex items-center justify-center w-11 h-11 rounded-sm border bg-surface-card focus-visible:ring-2 focus-visible:ring-primary";
const panelId = (/** @type {Group} */ group) => `group-icons-${group.id}`;

/** @param {{ group: Group, open: boolean, onToggle: () => void, t: T }} props */
export function GroupIconButton({ group, open, onToggle, t }) {
  const shown = groupIcon(group);
  return (
    <IconButton
      label={t("group_icon_aria", { name: group.name })}
      aria-expanded={open}
      aria-controls={open ? panelId(group) : undefined}
      onClick={onToggle}
      className={`${TILE} shrink-0 md:w-8 md:h-8 ${open ? "border-primary" : "border-border hover:border-primary/40"} ${shown ? "text-primary" : "text-fg-muted"}`}
      data-testid="product-group-icon-open"
    >
      {shown ? <GroupIcon id={shown} size={24} /> : <Plus size={18} aria-hidden="true" />}
    </IconButton>
  );
}

/** @param {{ group: Group, onPick: (icon: string) => void, t: T }} props */
export function GroupIconSet({ group, onPick, t }) {
  const shown = groupIcon(group);
  const searchId = `${panelId(group)}-search`;
  const heading = `${panelId(group)}-heading`;
  const [query, setQuery] = useState("");
  const found = searchGroupIcons(query, (id) => t(`group_icons.${id}`));
  const searching = query.trim() !== "";
  return (
    <div id={panelId(group)} role="group" aria-labelledby={heading} className="mt-2 border border-border rounded-md p-3 bg-surface-card" data-testid="product-group-icons">
      <SmallTitle id={heading} className="mb-2">
        {t("group_icon_heading", { name: group.name })}
      </SmallTitle>
      <label className="sr-only" htmlFor={searchId}>{t("group_icon_search")}</label>
      <Input
        id={searchId}
        type="search"
        placeholder={t("group_icon_search")}
        value={query}
        autoComplete="off"
        onChange={(/** @type {any} */ e) => setQuery(e.target.value)}
        startAdornment={<MagnifyingGlass size={18} aria-hidden="true" />}
        data-testid="product-group-icon-search"
      />
      {/* Mounted before the first search, so a screen reader hears each change. */}
      <p role="status" className={searching && found.length === 0 ? "text-sm text-fg-muted mt-3 break-words" : "sr-only"} data-testid="product-group-icon-status">
        {searching ? (found.length ? t("group_icon_found", { count: found.length }) : t("group_icon_not_found", { query: query.trim() })) : ""}
      </p>
      {/* Above the icons: 70 of them are longer than a phone's screen. */}
      <Button type="button" variant="outlined" size="sm" aria-pressed={group.icon === NO_ICON} onClick={() => onPick(NO_ICON)} className="mt-3 w-full" data-testid="product-group-icon-none">
        {t("group_icon_none")}
      </Button>
      {found.length > 0 && (
      <div className="mt-3 grid grid-cols-[repeat(auto-fill,2.75rem)] gap-2 justify-between">
        {found.map(({ id }) => (
          <IconButton
            key={id}
            label={t(`group_icons.${id}`)}
            aria-pressed={id === shown}
            onClick={() => onPick(id)}
            className={`${TILE} text-primary ${id === shown ? "border-primary ring-1 ring-primary bg-green-50" : "border-border hover:border-primary/40"}`}
            data-testid="product-group-icon"
          >
            <GroupIcon id={id} size={24} />
          </IconButton>
        ))}
      </div>
      )}
    </div>
  );
}
