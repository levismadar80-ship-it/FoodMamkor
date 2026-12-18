# MEH-2109 fullscreen map in the MCP Apps view (13/12/2026)

Harness: a host page in Chromium that embeds the built view (`mcp_apps.RESULTS_HTML`) in a
`sandbox="allow-scripts"` iframe and speaks the host side of MCP Apps 2026-01-26
(`ui/initialize` with `hostContext.availableDisplayModes`, `tool-result`,
`ui/request-display-mode`, `host-context-changed`). Leaflet is served from the repo's own
`frontend/node_modules/leaflet` 1.9.4 under the unpkg URL, so the SRI hash is checked against
the real bytes. Tiles are a blank stand-in: the sandbox cannot reach tile.openstreetmap.org.

| Run | Result |
|---|---|
| inline, host offers fullscreen, 8 results (7 with a pin) | 8 cards, «הצגה במפה» button |
| inline, host offers inline only | 8 cards, no button |
| inline, 1 result without a pin | no button |
| fullscreen 390 / 1280 / dark | 8 list cards, 7 pins, pin click selects card 2, card click selects pin 4 and opens its tooltip |
| hostile name `<img src=x onerror=…>` | rendered as text, `window.pwned` false |
| fullscreen, 1 result | 1 pin, zoom 13 |
| Leaflet bytes tampered | SRI blocks the script, list still shows, 0 pins |
| Escape in fullscreen | back to the 8-card carousel with the button |

Screenshots (390 and 1280, not committed): project files `ai-readiness/mcp-apps/fullscreen-map/v2/`
(inline-many, inline-nofs, inline-nopins, fs-phone, fs-desktop, fs-dark, fs-one, fs-tampered, fs-back).

Not verified: the real hosts (Claude, ChatGPT). Whether they grant fullscreen to this view, and
what Referer their sandbox sends to the OSM tile server (OSM refuses requests without one), is
checked after the release on production.
