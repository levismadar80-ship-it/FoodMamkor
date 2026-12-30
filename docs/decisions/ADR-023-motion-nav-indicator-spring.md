# ADR-023 — Motion: restrained spring for the bottom-nav active-indicator

**Status:** Accepted
**Date:** 2026-06-16
**Deciders:** Sapir
**Source:** MEH-789

## Context
The motion system is locked to fade + slide on ease-out, with bounce/spring banned (design-principles.md: "No bouncy/spring animations except Ken Burns"; FadeInSection.jsx: the only primitive is fade+slide). Ken Burns is a slow zoom, not a spring — so no element uses a spring today. MEH-789 adopts the 2026 platform-standard floating-pill nav with a sliding active-indicator; Instagram and WhatsApp (iOS 26 "Liquid Glass") both use it, and Sapir chose that transition. The IG/WA feel is spring-based; a pure ease-out tween reads flat against the reference.

## Decision
Permit ONE restrained spring, scoped to the BottomNav active-indicator position transition only (framer-motion `layoutId` shared-layout). Bounded envelope:
- single subtle overshoot ≤ ~10%, settle ≈ 200–260ms (near the 150–300ms band)
- recommended: framer `transition={{ type:"spring", stiffness:520, damping:32, mass:1 }}` (tune in QA); conservative fallback = tween `cubic-bezier(.34,1.4,.5,1)`
- `prefers-reduced-motion` → instant (already global: CSS @media + `<MotionConfig reducedMotion="user">` — no extra work)
- backdrop-filter is never animated (reuse the MEH-732 guardrail)
- The indicator may additionally use a subtle DIRECTIONAL liquid-stretch during travel: it elongates along the travel axis between the old and new tab, then contracts to the target (animate position + width/scaleX with a restrained spring). Moderate intensity, tunable in QA. prefers-reduced-motion → instant, no stretch.

Everywhere else stays no-spring: reveals (FadeInSection), buttons, cards, page/route transitions, hover — all keep fade+slide / `ease-quart`.

## Consequences
- design-principles.md motion line gains a one-line carve-out pointing here.
- Sanctioned-spring count = 1 (the nav indicator). Any future spring needs its own ADR.
- Central component → `/adversarial-review` required before merge.
- Spring config is a framer constant — motion can't live in DESIGN.md (the @google/design.md exporter drops cubic-bezier/ms; same reason as the globals.css motion utils).

## Alternatives rejected
- Pure ease-out tween (no spring): on-policy but reads flat vs the IG/WA reference chosen.
- Spring allowed globally: unbounded bounce risk; contradicts the editorial-calm DNA.
- True iOS Liquid Glass motion: native-only, not web-reproducible.
- SVG gooey/metaball stretch (true IG / iOS-26 Liquid-Glass look): rejected for web — animating an SVG filter on a moving element is GPU-heavy on mid-range Android and double-costs with the pill's existing backdrop-filter glass. The native effect is Apple-only (glassEffectID/GlassEffectContainer).

## Amendment — 29/12/2026: a glide at the tap, no spring
The bar was rebuilt on 28/12/2026 without framer-motion, so no spring is left on the site. The fill now moves by a plain CSS transition (`transform`, 300ms, `ease-quart`) and starts at the tap: `lib/use-bar-mark.js` marks the tapped place until its page opens. Before that it waited for the page, came back to the old tab under a slow network, and jumped. Between the tabs and the cart, which is a shape of its own, one fill fades out and the other in. Framework7 9.4 and Konsta UI 5.6 (MIT) move their highlight at the tap in the same way; no code was copied. The spring exception above is no longer used.

## Amendment 2 — 29/12/2026: the finger's part, as in Framework7
Sapir asked for the movement to be as close to the open source bar as it can be. The fill comes to the finger as it lands (not when it lifts), follows it along the bar, grows by 1.4 and turns into a clear lens, and the tab it is lifted from opens. Durations (300ms), curves (`ease-out` under the finger, `ease` at rest) and the 1.4 are Framework7's (MIT); the bar's own 3% swell stays from Sapir's recording. Its touch code counts from the left: measured in 9.4 with `dir="rtl"`, the mark runs out of the bar. So the place counts from the start edge, as Ionic's segment does (MIT). Two differences on purpose: a finger moved off the bar lets go and opens nothing (WCAG 2.5.2; the original opens the nearest tab), and a drag that comes back to the open page does not open it again. No library was added: `lib/bar-finger.js`, fetched after the page has loaded, so the first load does not grow. A mouse, a keyboard and a screen reader's click use the links as before; reduced motion keeps the place and drops the glide and the growth.
