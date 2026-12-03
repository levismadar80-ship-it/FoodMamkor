import { expect, type Locator } from "@playwright/test";

/**
 * Module:   _hydrated
 * Purpose:  Wait until React owns one element (its props are attached), for a
 *           spec that types into or clicks a control right after `goto`.
 * Does NOT: assert what the control does. It is a readiness gate.
 * Related:  flows/35-archetype-channel-smoke.spec.ts (MEH-2985, the first
 *           inline copy), flows/14-language-toggle.spec.ts (onClick form),
 *           flows/_settled-field.ts (one React-owned copy of a field).
 * History:  MEH-4176 (creation): the hero search on / was filled and clicked
 *           while the server copy was still unhydrated, so React reset the
 *           field to "" and the submit's handler was not there yet — nothing
 *           navigated for 20 s, and the retry passed in 2.6 s.
 *
 * React writes the element's props on the node under a `__reactProps$…` key
 * when it takes the node over (hydration or a client render). The product
 * cannot move that key, so the gate cannot be satisfied by the thing under
 * test. A control that never hydrates fails here, by `label`.
 */
export async function hydrated(target: Locator, label: string): Promise<void> {
  await expect
    .poll(() => target.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps"))), {
      message: `${label} never hydrated`,
      timeout: 15_000,
    })
    .toBe(true);
}
