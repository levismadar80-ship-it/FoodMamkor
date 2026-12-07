# MEH-2109 phase 2: MCP Apps view, run in Chromium (07/12/2026)

Harness: a host page with the view in a `sandbox="allow-scripts"` iframe
(srcdoc = `RESULTS_HTML`), answering `ui/initialize` and sending
`ui/notifications/tool-result` like an MCP Apps host. Playwright, Chromium.

| Run | Data | Result |
|---|---|---|
| Normal, 390 and 1280 wide | 3 businesses (verified + delivery + pickup, pickup only, delivery only) | 3 cards, RTL, chips «מאומת» «משלוח» «איסוף עצמי», rating line «★ 4.8 (12 ביקורות)», link «לכל בתי העסק». Messages sent: `ui/initialize`, `ui/notifications/initialized`, `ui/notifications/size-changed` |
| Hostile | name `<img src=x onerror=…>`, url `javascript:…`, image on another origin, more_results_url `javascript:…`, then a host `ui/resource-teardown` request | name shown as text, 0 images, no href on the name link, «לכל בתי העסק» hidden, clicking the name sent no `ui/open-link`, `window.top.pwned` stayed 0, teardown answered (`reply#99`) |

Screenshots (not committed, rule MEH-3534): project files
`ai-readiness/mcp-apps/phone.png` and `desktop.png`.

## Design pass (07/12, after Sapir asked for a better design)

Carousel (216 px cards, scroll-snap, next card peeks), a 4:3 photo on top of
each card (Cloudinary only; no photo or a broken one shows the name's first
letter on the brand cream), a two-line description, a single result shown as
one wide card, and the host's theme and design tokens from `hostContext`
(`theme`, `styles.variables`, also on `host-context-changed`) with the brand
green kept for the name, chips and link.

| Run | Result |
|---|---|
| 3 results, light, 390 | 3 cards, photo on the first, «מ» on the photo-less one, the next card peeks |
| 3 results, host dark tokens, 390 | `data-theme=dark`, host background and text colours, lighter green for contrast |
| 1 result, 390 | one wide card |
| 3 results, 1280 | all 3 visible, the broken image falls back to «ג» |
| Hostile (unchanged run) | still nothing executed, no href, no foreign image |

In the sandbox the Cloudinary host is unreachable, so the photo was served by
a Playwright route with a repo image. Screenshots in project files
`ai-readiness/mcp-apps/` (many-light, many-dark, one-light, many-desktop).

## Business card and host theming (07/12, approved by Sapir «מאשרת הכל תעשה את זה»)

`get_business` now points at the same view; it renders one card with a 16:9
photo, a four-line description, up to 6 products with prices («18–24 ₪», kept
in order in RTL), and the button «לעמוד המלא של {name}» (existing he.json
string). Theming follows the spec text of 2026-01-26 (read from
modelcontextprotocol/ext-apps): host colours arrive as `light-dark()`, so the
view sets `color-scheme` from `hostContext.theme`; `styles.css.fonts` is
injected once. Runs: biz-light, biz-dark (host tokens as `light-dark()`),
plus the earlier runs again, and the hostile run again: unchanged.

## Claude's MCP Apps design guidelines applied (07/12, Sapir «מאשרת את הכל תבדוק ותעשה מה שצריך לגבי שאר המדריכים»)

Source: https://claude.com/docs/connectors/building/mcp-apps/design-guidelines (read 07/12).

| Guideline | Change |
|---|---|
| Carousel: 3–8 items, image + title + up to 3 lines of metadata + 1 optional CTA | at most 8 cards; the categories line dropped (city·rating, 2-line description, chips) |
| Inline card: at most 4–5 data points, 2 actions | business card shows 3 products, one button |
| Tap targets 44 × 44 pt | the button and «לכל בתי העסק» are 44 px tall |
| Safe areas (`hostContext.safeAreaInsets`) | applied as body padding and carousel `scroll-padding` (RTL: start = right) |
| Skeletons, not spinners, while loading | 3 skeleton cards until the result arrives; no animation under reduced motion |
| Typography: three sizes, two weights | 15 / 13 / 12 px, 400 / 600 |
| Declare display modes in `ui/initialize` | `availableDisplayModes: ["inline"]` (fullscreen is the separate map task) |
| Text alternatives | photo alt = business name |

Runs: skeleton, many-mobile-safe (insets 16/24), and every earlier run again; the hostile run is unchanged.
