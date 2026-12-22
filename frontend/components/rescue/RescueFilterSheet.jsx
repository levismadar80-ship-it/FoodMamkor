// @ts-check
"use client";

/**
 * Module:   RescueFilterSheet
 * Purpose:  The /rescue filters as one «סינון» button and a panel, the way
 *           Too Good To Go and SpareEat do it (Sapir 04/12/2026): pickup day
 *           as one choice, kosher and vegan as switches, bag type as tiles,
 *           then «ניקוי הכל» and «הצגת N סלים». Results update as she taps;
 *           the button only closes the panel.
 * Does NOT: filter or count (lib/rescue-filters.js), or hold the choice
 *           (RescueList owns it). An option that would leave no bag is not
 *           shown (dropZeroChips, MEH-3128); a picked one always stays.
 * Related:  components/ui/Dialog.jsx (the modal contract) ·
 *           components/ui/PillChoice.jsx · components/ui/Switch.jsx.
 * History:  rescue-filters (creation, 04/12/2026; replaced the chip row).
 */

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import {
  Bread,
  Carrot,
  Cheese,
  ForkKnife,
  Funnel,
  X,
} from "@phosphor-icons/react";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Heading from "@/components/ui/Heading";
import IconButton from "@/components/ui/IconButton";
import PillChoice from "@/components/ui/PillChoice";
import Switch from "@/components/ui/Switch";
import { dropZeroChips } from "@/lib/chip-gate";
import { RESCUE_FILTERS, setDay } from "@/lib/rescue-filters";

const TYPE_ICONS = {
  meal: ForkKnife,
  bakery: Bread,
  deli: Cheese,
  produce: Carrot,
};
const DAY_KEYS = ["today", "tomorrow"];
const DIET_KEYS = ["kosher", "vegan"];

/** One name for each option, both inside the sheet and on applied tags. */
export function useRescueFilterLabel() {
  const t = useTranslations("rescue.list.filters");
  const tDay = useTranslations("events.list");
  const tAxes = useTranslations("filter_axes");
  const tChips = useTranslations("map_category_chips");
  return (/** @type {string} */ key) => {
    if (key === "today") return tDay("when_today");
    if (key === "tomorrow") return tDay("when_tomorrow");
    if (key === "vegan") return tAxes("vegan_all.label");
    if (key === "produce") return tChips("produce");
    return t(key);
  };
}

/** @param {{ keys: string[], counts: Record<string, number>, active: Set<string> }} args */
function shownKeys({ keys, counts, active }) {
  return dropZeroChips({
    chips: keys.map((key) => ({ key })),
    counts,
    active: [...active],
  }).map((c) => c.key);
}

/**
 * @param {{ counts: Record<string, number>, active: Set<string>, resultCount: number,
 *   onChange: (next: Set<string>) => void,
 *   mobile?: { open: boolean, onClose: () => void, id: string,
 *     city: import("react").ReactNode, sort: import("react").ReactNode,
 *     onClear: () => void, dirty: boolean, loading: boolean, failed: boolean } }} props
 */
export default function RescueFilterSheet({
  counts,
  active,
  resultCount,
  onChange,
  mobile,
}) {
  const t = useTranslations("rescue.list.filters");
  const tList = useTranslations("rescue.list");
  // Labels another screen already owns are read from there, not copied
  // (messages-hygiene-guard): the shared filter sheet, the day chips of the
  // events list, the vegan axis and the produce category chip.
  const tSheet = useTranslations("filters.sheet");
  const label = useRescueFilterLabel();
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const dayKeys = shownKeys({ keys: DAY_KEYS, counts, active });
  // One day only (every bag is today's) is the same as «הכל»: no day group.
  const days =
    dayKeys.length > 1 || DAY_KEYS.some((key) => active.has(key))
      ? dayKeys
      : [];
  const diets = shownKeys({ keys: DIET_KEYS, counts, active });
  const types = shownKeys({
    keys: RESCUE_FILTERS.filter((f) => f.group === "type").map((f) => f.key),
    counts,
    active,
  });
  // A panel with one lonely option says nothing: below two, no button at all.
  if (!mobile && days.length + diets.length + types.length < 2 && active.size === 0)
    return null;
  const toggle = (/** @type {string} */ key) => {
    const next = new Set(active);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  };
  const day = DAY_KEYS.find((key) => active.has(key)) || "all";
  const close = mobile ? mobile.onClose : () => setOpen(false);

  return (
    <>
      {!mobile && <Button
        variant={active.size ? "secondary" : "outlined"}
        size="sm"
        leadingIcon={<Funnel aria-hidden="true" size={16} />}
        onClick={() => setOpen(true)}
        data-testid="rescue-filters"
        aria-haspopup="dialog"
      >
        {tSheet("title")}
        {active.size > 0 && (
          <span
            className="ms-1 rounded-full bg-primary text-white text-xs font-bold min-w-5 h-5 px-1.5 inline-grid place-items-center"
            data-testid="rescue-filters-count"
          >
            {active.size}
          </span>
        )}
      </Button>}

      <Dialog
        id={mobile?.id}
        mobileSheet={Boolean(mobile)}
        open={mobile?.open ?? open}
        onClose={close}
        labelledBy={titleId}
        size="md"
        testId={mobile ? "rescue-mobile-filters-sheet" : "rescue-filters-sheet"}
      >
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-border">
          <Heading level={2} id={titleId} className="text-xl">
            {tSheet("title")}
          </Heading>
          <IconButton
            label={tSheet("close_aria")}
            onClick={close}
            className="w-11 h-11 rounded-full grid place-items-center hover:bg-primary/5"
          >
            <X size={20} aria-hidden="true" />
          </IconButton>
        </div>

        <div className={mobile ? "space-y-5 py-4" : "space-y-5 py-4 max-h-[60vh] overflow-y-auto"}>
          {mobile?.city}
          {mobile?.failed && <p role="status" className="text-sm text-error">{tList("failed")}</p>}
          {days.length > 0 && (
            <PillChoice
              label={t("group_day")}
              value={day}
              options={[
                { value: "all", label: t("all") },
                ...days.map((key) => ({ value: key, label: label(key) })),
              ]}
              onChange={(v) =>
                onChange(
                  setDay(active, /** @type {"all"|"today"|"tomorrow"} */ (v)),
                )
              }
              testId="rescue-filters-day"
            />
          )}

          {diets.length > 0 && (
            <section>
              <Heading
                level={3}
                variant="sans"
                size={4}
                className="text-sm mb-1"
              >
                {t("group_diet")}
              </Heading>
              {diets.map((key) => (
                <div
                  key={key}
                  className="flex items-center justify-between gap-3 py-2 border-b border-border last:border-0"
                >
                  <span className="text-base text-text">{label(key)}</span>
                  <Switch
                    checked={active.has(key)}
                    onClick={() => toggle(key)}
                    aria-label={label(key)}
                    data-testid={`rescue-filters-${key}`}
                  />
                </div>
              ))}
              {diets.includes("kosher") && (
                <p className="text-xs text-fg-muted mt-1">{t("kosher_note")}</p>
              )}
            </section>
          )}

          {types.length > 0 && (
            <section>
              <Heading
                level={3}
                variant="sans"
                size={4}
                className="text-sm mb-2"
              >
                {t("group_type")}
              </Heading>
              <div className="grid grid-cols-2 gap-2">
                {types.map((key) => {
                  const Icon =
                    TYPE_ICONS[/** @type {keyof typeof TYPE_ICONS} */ (key)];
                  const on = active.has(key);
                  return (
                    <Button
                      key={key}
                      variant={on ? "secondary" : "ghost"}
                      size="sm"
                      aria-pressed={on}
                      onClick={() => toggle(key)}
                      leadingIcon={
                        Icon ? (
                          <Icon
                            aria-hidden="true"
                            size={20}
                            weight={on ? "fill" : "regular"}
                          />
                        ) : undefined
                      }
                      className={`justify-start border ${on ? "border-primary" : "border-border"}`}
                      data-testid={`rescue-filters-${key}`}
                    >
                      {label(key)}
                    </Button>
                  );
                })}
              </div>
            </section>
          )}
          {mobile?.sort}
        </div>

        <div className="flex items-center justify-between gap-3 pt-3 border-t border-border">
          <Button
            variant="text"
            size="sm"
            onClick={mobile ? mobile.onClear : () => onChange(new Set())}
            disabled={mobile ? !mobile.dirty : !active.size}
            data-testid="rescue-filters-clear"
          >
            {tSheet("clear")}
          </Button>
          <Button
            variant="primary"
            size="md"
            onClick={close}
            disabled={mobile?.loading}
            data-testid="rescue-filters-apply"
          >
            {mobile?.loading ? tList("loading") : mobile?.failed ? tSheet("close_aria") : t("apply", { count: resultCount })}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
