/**
 * Module:   next-proxy-fresh-socket
 * Purpose:  In a server started by `npm run start` (CI, Docker), every /api request
 *           the rewrite proxy forwards opens a fresh connection to the backend
 *           instead of reusing a pooled one the backend's edge may have closed.
 * Touches:  http(s).Agent.prototype.keepSocketAlive in this Node process only.
 * Does NOT: run on Vercel. Production and previews proxy /api through Vercel's
 *           own rewrites and never execute `npm run start`.
 * Related:  node_modules/next/dist/server/lib/router-utils/proxy-request.js
 *           (Next 16.4.6: a proxy error is answered with a bare 500
 *           "Internal Server Error"); next/dist/compiled/httpxy (module-level
 *           agents `keepAlive: true` with no idle timeout).
 * History:  MEH-4502 (creation).
 *
 * Why (MEH-4502, measured 09/12/2026): the rewrite proxy keeps backend
 * sockets in a pool forever, while Railway's edge closes an HTTP/1.1
 * connection after 60 s idle (docs.railway.com «Specs & Limits»). A request
 * written to a socket the far end has dropped fails with ECONNRESET, and Next
 * turns that into a 500 the browser sees as a backend error. The WebKit core
 * leg saw one on /map (run 48282064233): Railway logged no 5xx in that hour
 * and no /producers row for the failed request. `__tests__/NextProxyFreshSocket.test.js`
 * reproduces it against Next's own proxy code and shows it gone with this file.
 *
 * `keepSocketAlive` is Node's documented hook for "may the agent keep this
 * socket for reuse" (nodejs.org/api/http.html#agentkeepsocketalivesocket);
 * answering false closes it after its response. httpxy builds its agents
 * itself and Next passes no agent option, so this hook is the one place an
 * app can reach them. The cost is one new connection per /api request from
 * this server; the browser's own connection to the server is unchanged.
 */
"use strict";

const http = require("node:http");

// DO NOT return true for some sockets "to keep it fast" — a pooled socket is
// exactly the one the edge can have closed (MEH-4502).
http.Agent.prototype.keepSocketAlive = function keepSocketAlive() {
  return false;
};
