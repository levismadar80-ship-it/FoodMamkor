// @ts-check
"use client";

/**
 * Module:   PartnerStoresField
 * Purpose:  The «נמכר דרך חנויות אחרות» answer (MEH-3977): a checkbox, and
 *           under it the store names, comma separated. One control for the
 *           owner's DeliveryCard and the admin create form.
 * Does NOT: validate names (the server trims, dedupes, caps at 10 × 60 chars:
 *           backend/app/schemas/partner_stores.py) or decide the location
 *           rule (callers: place OR delivery OR stores).
 *           Under the names, one-tap chips of stores other businesses already
 *           list (MEH-4272, GET /partner-stores), so a store is spelled the
 *           same way everywhere; a name not on the list is still typed.
 * Related:  components/PartnerStoresLine.jsx (the page side),
 *           backend/app/routers/partner_stores.py (the chip list).
 * History:  MEH-3977 (creation); MEH-4272 (known-store chips).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useApi } from "@/lib/use-api";
import { KnownPartnerStoresSchema as KnownStoresSchema } from "@/lib/api-responses";
import Button from "@/components/ui/Button";
import Checkbox from "@/components/ui/Checkbox";
import Input from "@/components/ui/Input";
import SHARED from "@/lib/server-constants.json";

// MEH-4272: enough to cover the usual stores without a wall of chips.
const MAX_CHIPS = 8;
// The server's cap (schemas/partner_stores.py): at the cap a tap could only
// earn a 422 on save, so the chips go away.
const MAX_STORES = SHARED.max_partner_stores;

/** "פארמרים, הענתיות ,," → ["פארמרים", "הענתיות"]. */
export function parsePartnerStores(text) {
  return (text || "")
    .split(/[,،]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * "פארמרים" + "הענתיות" → "פארמרים, הענתיות"; a trailing comma or blank entry
 * the person left is dropped, so there is one separator.
 * @param {string} text @param {string} name
 */
export function appendStore(text, name) {
  return [...parsePartnerStores(text), name].join(", ");
}

/**
 * The known store names (MEH-4272), read once the field is open. A failed
 * read or a payload that does not parse leaves the list empty: the chips are
 * a shortcut, typing still works.
 * @param {boolean} open
 * @returns {string[]}
 */
function useKnownStores(open) {
  const { data } = useApi("/partner-stores", {
    enabled: open,
    view: "known-stores",
    transform: (raw) => {
      const parsed = KnownStoresSchema.safeParse(raw);
      return parsed.success ? parsed.data : [];
    },
  });
  return data ?? [];
}

/**
 * Chips for the known stores not already in the list (case-insensitive).
 * 0 left, or the cap already reached → nothing at all, not an empty heading.
 * @param {{ known: string[], chosen: string[], onPick: (name: string) => void, testId: string }} props
 */
function KnownStoreChips({ known, chosen, onPick, testId }) {
  const t = useTranslations("partner_stores");
  if (chosen.length >= MAX_STORES) return null;
  const taken = new Set(chosen.map((s) => s.toLowerCase()));
  const left = known.filter((s) => !taken.has(s.toLowerCase())).slice(0, MAX_CHIPS);
  if (left.length === 0) return null;
  return (
    <div role="group" aria-label={t("known_label")} className="mt-2" data-testid={`${testId}-known`}>
      <p className="mb-1 text-xs text-text-muted">{t("known_label")}</p>
      <div className="flex flex-wrap gap-2">
        {left.map((name) => (
          <Button
            key={name}
            type="button"
            variant="secondary"
            size="sm"
            aria-label={t("known_add", { name })}
            onClick={() => onPick(name)}
          >
            {`+ ${name}`}
          </Button>
        ))}
      </div>
    </div>
  );
}

/**
 * `onOpenChange` tells the form the box is ticked, so a ticked box with no name
 * can be stopped; `error` is what it then says at the names field, whose id is `${testId}-names`.
 * A form that keeps the tick itself (sign-up, whose saved draft can come back
 * while the field is on screen, MEH-4467) passes `open`.
 * @param {{ value: string[], onChange: (stores: string[]) => void, testId?: string, open?: boolean, onOpenChange?: (open: boolean) => void, error?: string, rowClassName?: string }} props
 */
export default function PartnerStoresField({ value, onChange, testId = "partner-stores", open: openByForm, onOpenChange, error, rowClassName = "flex items-center gap-2 text-sm" }) {
  const t = useTranslations("partner_stores");
  const [openHere, setOpen] = useState(value.length > 0);
  const open = openByForm ?? openHere;
  const [typed, setText] = useState(value.join(", "));
  // What was typed, until the list changes from outside (a restored draft).
  const text = openByForm === undefined || parsePartnerStores(typed).join() === value.join() ? typed : value.join(", ");
  const known = useKnownStores(open);
  /** @param {string} next */
  const write = (next) => {
    setText(next);
    onChange(parsePartnerStores(next));
  };
  return (
    <div className="space-y-2">
      <Checkbox
        className={rowClassName}
        data-testid={`${testId}-toggle`}
        checked={open}
        onChange={(e) => {
          setOpen(e.target.checked);
          onOpenChange?.(e.target.checked);
          if (!e.target.checked) {
            setText("");
            onChange([]);
          }
        }}
      >
        <span className="text-sm">{t("field_label")}</span>
      </Checkbox>
      {open && (
        <div className="ms-6 border-s-2 border-border ps-4 pt-1">
          <Input
            id={`${testId}-names`}
            error={error}
            label={t("names_label")}
            helperText={t("names_hint")}
            placeholder={t("names_placeholder")}
            value={text}
            data-testid={`${testId}-names`}
            onChange={(e) => write(e.target.value)}
          />
          <KnownStoreChips
            known={known}
            chosen={parsePartnerStores(text)}
            onPick={(name) => write(appendStore(text, name))}
            testId={testId}
          />
        </div>
      )}
    </div>
  );
}
