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
