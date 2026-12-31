// @ts-check
"use client";

/**
 * Module:   PresenceLookup
 * Purpose:  The box beside a presence-check question that sends the owner to
 *           look for herself (MEH-4407): one field with one link in it that
 *           opens in a new tab. Enter in the field opens the same link.
 * Does NOT: call any service, or keep what is typed.
 * Related:  components/join/PresenceMapsSearch.jsx · components/join/PresenceAskChatGpt.jsx.
 */

import Card from "@/components/ui/Card";
import FieldAction from "@/components/ui/FieldAction";
import SHARED from "@/lib/server-form-constants.json";

/**
 * @param {{ label: string, cta: string, href: string, value: string,
 *   onValue: (value: string) => void, testIds: { box: string, field: string, open: string } }} props
 */
export default function PresenceLookup({ label, cta, href, value, onValue, testIds }) {
  return (
    <Card as="form"
      onSubmit={(e) => { e.preventDefault(); window.open(href, "_blank", "noopener"); }}
      className="mb-6" data-testid={testIds.box}
    >
      <FieldAction
        id={testIds.field}
        label={label}
        labelAbove
        action={cta}
        actionHref={href}
        actionTestId={testIds.open}
        value={value}
        onChange={(e) => onValue(e.target.value)}
        maxLength={SHARED.field_max.BusinessSuggestionCreate.name} /* a business name and a city, sent in a link */
        autoComplete="off"
        data-testid={testIds.field}
      />
    </Card>
  );
}
