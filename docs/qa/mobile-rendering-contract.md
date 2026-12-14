# Mobile rendering regression checks

A successful initial paint is not sufficient: navigation can restore the URL, scroll position, and cached UI at different times. Put the semantic and geometry checks in a browser test; use visual diffs as a second signal, not as a substitute for the journey.

| Scenario | Contract |
| --- | --- |
| Home/list → business → Back; list ↔ map → Back/Forward | Read the chrome on the first animation frame as well as at rest. No stale route or change in header geometry, no lost committed filters, no orphaned dialog or scroll lock. |
| Scrolling a business photo under the sticky header | Action cluster is wholly available or hidden and inert; returning to the photo restores it without a layout shift. The short search label does not change its business scope. |
| An in-place disclosure (contact methods, FAQ preview, group-buy explanation) | Open, close, and reopen with the same trigger. Assert expanded state, reachable content, and focus continuity. Do not impose collapse on deliberate pagination/load-more controls. |
| Two nearby business cards with one-/two-line titles, optional rating, and one-/multi-line delivery | Keep the context directly under each card’s own title. Align only the visible one-pixel divider within a grid row. Do not clip fulfillment, reserve a second heading line on a short card, or align cards across separate rows. |
| Business saves on photos | Put the photo and save control in the shared card action surface. Verify the same single light stroke on a real photo and brand ink on a missing or failed photo, in both saved and recently viewed rails. |
| Phone and desktop breakpoints | Check 320/390 CSS pixels, Hebrew RTL, 200% text, landscape, and the one-/many-item cases. Check dedicated iPhone Safari for swipe Back, the software keyboard and browser-toolbar resize. |

Run the focused WebKit/Chromium journeys before merging, including `58-back-keeps-the-list.spec.ts` and the paired-card geometry assertions. Use the existing Playwright traces for the first failure. For visual baselines, pin viewport, fixture content, fonts and animations; capture the visible state after settled layout as well as explicit Back/Forward timing checks. Review changed baselines instead of auto-accepting them.

References: [Next.js preserved UI state](https://nextjs.org/docs/app/guides/preserving-ui-state), [WAI Disclosure pattern](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/), [Playwright visual comparisons](https://playwright.dev/docs/test-snapshots).
