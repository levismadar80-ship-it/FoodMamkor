// @ts-check
"use client";

/**
 * Module:   ChoiceDisclosure
 * Purpose:  One choice from a list, folded to the option that is picked: a row
 *           with its name, one line about it and «שינוי». A tap opens the full
 *           list of radios; a tap on an option closes it again.
 * Does NOT: hold the picked value, or close on the arrow keys. Arrowing through
 *           native radios selects each one on the way, so a keyboard pick leaves
 *           the list open and she closes it from the row. Fields that belong to
 *           an option (an address, a link) are the host's, outside the list.
 * Related:  components/EventPlaceField.jsx, components/RegistrationMethodField.jsx,
 *           ui/Checkbox.jsx (the radio rows), ui/PillChoice.jsx (a few short
 *           options that all stay on screen).
 * History:  MEH-4467, 23/12/2026 (creation).
 */

import { useId, useRef } from "react";
import { useTranslations } from "next-intl";
import { CaretDown } from "@phosphor-icons/react";
import Checkbox from "@/components/ui/Checkbox";
import Pressable from "@/components/ui/Pressable";
import { uiNames } from "@/components/ui/UiNames";

/**
 * @typedef {{ key: string, id: string, label: string, hint?: string | null, disabled?: boolean, testId?: string }} ChoiceOption
 */

/** @param {{ option: ChoiceOption, name: string, checked: boolean, onPick: () => void, onKeyDown: () => void }} props */
function DisclosureOption({ option, name, checked, onPick, onKeyDown }) {
  const hintId = option.hint ? `${option.id}-hint` : undefined;
  return (
    <Checkbox
      radio
      id={option.id}
      name={name}
      value={option.key}
      checked={checked}
      disabled={option.disabled}
      aria-describedby={hintId}
      data-testid={option.testId}
      // onClick as well as onChange: tapping the option already picked fires no
      // change, and should still close the list.
      onChange={onPick}
      onClick={onPick}
      onKeyDown={onKeyDown}
      className="flex w-full items-start gap-3 px-[min(0.75rem,3.75vw)] py-3"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium text-text">{option.label}</span>
        {option.hint && (
          <span id={hintId} className="block text-xs text-fg-muted mt-0.5">
            {option.hint}
          </span>
        )}
      </span>
    </Checkbox>
  );
}

/**
 * @param {{
 *   id: string,
 *   legend: string,
 *   required?: boolean,
 *   options: ChoiceOption[],
 *   value: string,
 *   onChange: (key: string) => void,
 *   summary?: { label: string, hint?: string | null } | null,
 *   placeholder?: string,
 *   open: boolean,
 *   onOpenChange: (open: boolean) => void,
 *   error?: string,
 *   "data-testid"?: string,
 * }} props `id` is the row's id, the focus target of a failed submit. `summary`
 *   is what the closed row says; null shows `placeholder`.
 */
export default function ChoiceDisclosure(props) {
  const { id, legend, required = false, options, value, onChange, summary = null, placeholder = "", open, onOpenChange, error } = props;
  const t = useTranslations("choice_disclosure");
  const name = useId();
  const legendId = `${id}-legend`;
  const panelId = `${id}-list`;
  const errorId = `${id}-error`;
  const rowRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const byPointer = useRef(false);

  const pick = (/** @type {string} */ key) => {
    if (key !== value) onChange(key);
    if (!byPointer.current) return;
    onOpenChange(false);
    rowRef.current?.focus();
  };

  return (
    <div role="group" aria-labelledby={legendId} data-testid={props["data-testid"]}>
      <span id={legendId} className="block text-sm font-medium text-text mb-1">
        {legend}
        {required && <span className="text-error" aria-hidden="true">{" *"}</span>}
      </span>
      <div className={`rounded-sm border bg-surface ${error ? "border-error" : "border-border"}`}>
        <Pressable
          ref={rowRef}
          id={id}
          // The question, then the row's own text: «טלפון» alone does not say
          // what it answers, and an empty row had no name at all.
          aria-labelledby={`${legendId} ${id}`}
          aria-expanded={open}
          aria-controls={panelId}
          aria-describedby={error ? errorId : undefined}
          onClick={() => {
            byPointer.current = false;
            onOpenChange(!open);
          }}
          className="flex w-full min-h-touch flex-wrap items-center gap-x-3 rounded-sm px-3 py-2 text-start focus-ring"
        >
          <span className="min-w-0 flex-1 basis-24">
            <span className={`block text-sm ${summary ? "font-medium text-text" : "text-fg-muted"}`}>
              {summary ? summary.label : placeholder}
            </span>
            {summary?.hint && !open && <span className="block text-xs text-fg-muted mt-0.5">{summary.hint}</span>}
          </span>
          {summary && !open && <span className="shrink-0 text-sm font-medium text-primary underline underline-offset-4">{t("change")}</span>}
          {(!summary || open) && (
            <CaretDown size={16} aria-hidden="true" className={`shrink-0 text-primary transition-transform ${open ? "rotate-180" : ""}`} />
          )}
        </Pressable>
        <div
          id={panelId}
          hidden={!open}
          onPointerDown={() => {
            byPointer.current = true;
          }}
          className="border-t border-border divide-y divide-border"
        >
          {options.map((option) => (
            <DisclosureOption
              key={option.key}
              option={option}
              name={name}
              checked={value === option.key}
              onPick={() => pick(option.key)}
              onKeyDown={() => {
                byPointer.current = false;
              }}
            />
          ))}
        </div>
      </div>
      {error && (
        <span id={errorId} className="text-xs text-error mt-1 block">
          {uiNames(error)}
        </span>
      )}
    </div>
  );
}
