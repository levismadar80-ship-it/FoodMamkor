// @ts-check
/**
 * Module:   agent-links
 * Purpose:  MEH-2109 — what the home page advertises to AI agents in its RFC
 *           8288 Link header (Ora `link-headers-discovery`): the Markdown twin,
 *           llms.txt, the sitemap, the ARD catalog, the API catalog and the
 *           public OpenAPI spec (/openapi.json).
 * Touches:  nothing — data read by middleware.js (the Link header on the
 *           home page) and next.config.js headers() (the API catalog type).
 * Does NOT: serve any of the targets (public/.well-known/*, app/index.md,
 *           app/llms.txt, app/sitemap.js). __tests__/AgentDiscovery.test.js
 *           fails when a target is not served.
 * History:  MEH-2109 (creation). CommonJS because next.config.js requires it.
 */
const HOME_PATHS = ["/", "/he", "/en"];

const AGENT_LINKS = [
  '</index.md>; rel="alternate"; type="text/markdown"',
  '</llms.txt>; rel="describedby"; type="text/plain"',
  '</sitemap.xml>; rel="sitemap"; type="application/xml"',
  '</.well-known/ard.json>; rel="ard"; type="application/json"',
  '</.well-known/api-catalog>; rel="api-catalog"',
  // MEH-2109 (ora phase 1): the public API's OpenAPI description.
  '</openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json"',
].join(", ");

// RFC 9727: the API catalog is a file without an extension, so its type is set by header.
const API_CATALOG_TYPE = 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"';

module.exports = { HOME_PATHS, AGENT_LINKS, API_CATALOG_TYPE };
