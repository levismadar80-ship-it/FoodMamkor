// @ts-check
/**
 * Module:   ui/ReadyMessage
 * Purpose:  A text ready to copy or send, shown as it will arrive (its own
 *           line breaks and spaces), with its buttons under it.
 * Used by:  no screen yet (share cards, caption preview, order messages).
 * Does NOT: copy or send (ShareMessageActions, ui/CopyButton, via `actions`),
 *           or warn (ui/InlineMessage).
 * History:  MEH-4467 (28/12/2026)
 */

/**
 * @param {{
 *   text: import("react").ReactNode,
 *   actions?: import("react").ReactNode,
 *   dir?: "auto" | "rtl" | "ltr",
 *   compact?: boolean,
 *   testId?: string,
 *   className?: string,
 * }} props
 *   text: a string, or nodes where one part needs isolating (a handle).
 *   dir auto: each line takes its own direction, as WhatsApp does, so a
 *   Latin first word does not turn a whole Hebrew message around.
 *   compact: a capped height that scrolls. testId is on the text box,
 *   className places the whole part.
 */
export default function ReadyMessage({ text, actions, dir = "auto", compact = false, testId, className = "" }) {
  return (
    <div className={`space-y-3 ${className}`.trim()}>
      <div
        dir={dir}
        data-testid={testId}
        // A box that scrolls must be reachable by keyboard.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={compact ? 0 : undefined}
        className={`whitespace-pre-wrap [overflow-wrap:anywhere] rounded-md border border-border bg-background-alt p-3 text-start text-sm text-text${dir === "auto" ? " own-direction" : ""}${compact ? " max-h-48 overflow-y-auto focus-ring" : ""}`}
      >
        {text}
      </div>
      {actions}
    </div>
  );
}
