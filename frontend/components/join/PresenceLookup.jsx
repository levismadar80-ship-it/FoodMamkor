// @ts-check
"use client";

/**
 * Module:   PresenceLookup
 * Purpose:  The box beside a presence-check question that sends the owner to
 *           look for herself (MEH-4407): one field and one link that opens in
 *           a new tab. Enter in the field opens the same link.
 * Does NOT: call any service, or keep what is typed.
 * Related:  components/join/PresenceMapsSearch.jsx · components/join/PresenceAskChatGpt.jsx.
 */

import ExternalLink from "@/components/ui/ExternalLink";
import Input from "@/components/ui/Input";

/**
 * @param {{ label: string, cta: string, icon: import("react").ReactNode, href: string, value: string,
 *   onValue: (value: string) => void, testIds: { box: string, field: string, open: string } }} props
 */
export default function PresenceLookup({ label, cta, icon, href, value, onValue, testIds }) {
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); window.open(href, "_blank", "noopener"); }}
      className="mb-6 space-y-3 rounded-lg border border-border bg-surface-card p-4" data-testid={testIds.box}
    >
      <Input label={label} value={value} onChange={(e) => onValue(e.target.value)} className="text-base" autoComplete="off" data-testid={testIds.field} />
      <ExternalLink href={href} newTab className="inline-flex min-h-touch items-center gap-2 rounded font-medium text-primary underline underline-offset-4 hover:text-primary-dark focus-ring" data-testid={testIds.open}>
        {icon}
        {cta}
      </ExternalLink>
    </form>
  );
}
