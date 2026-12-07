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
