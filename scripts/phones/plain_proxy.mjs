// Module:   plain_proxy
// Purpose:  The run's own site for the iPhone, over plain http. Safari on a real
//           iPhone stops at a certificate of our own, and plain http lacks two
//           things the site has everywhere else: Secure cookies are dropped (a
//           `__Secure-` name too, with or without the word) and
//           crypto.randomUUID is missing. Both are given back here.
// Does NOT: serve anyone but the run's own phones, or touch the site's code.
import http from "node:http";

const PORT = 3080;
const UUID = 'globalThis.crypto&&!crypto.randomUUID&&(crypto.randomUUID=()=>"10000000-1000-4000-8000-100000000000".replace(/[018]/g,(c)=>(c^(crypto.getRandomValues(new Uint8Array(1))[0]&(15>>(c/4)))).toString(16)));\n';

http.createServer((req, res) => {
  const chunk = /^\/_next\/static\/.*\.js(\?|$)/.test(req.url);
  const headers = { ...req.headers, "x-forwarded-proto": "http", "x-forwarded-host": req.headers.host };
  if (chunk) delete headers["accept-encoding"];
  if (headers.cookie) headers.cookie = headers.cookie.replace(/(^|;\s*)plain-/g, "$1__Secure-");
  const up = http.request({ agent: false, host: "127.0.0.1", port: 3000, method: req.method, path: req.url, headers }, (answer) => {
    const given = { ...answer.headers };
    delete given["strict-transport-security"];
    if (given["set-cookie"]) given["set-cookie"] = given["set-cookie"].map((c) => c.replace(/;\s*secure/i, "").replace(/^__Secure-/, "plain-"));
    if (chunk) delete given["content-length"];
    res.writeHead(answer.statusCode, given);
    if (chunk && answer.statusCode === 200) res.write(UUID);
    answer.on("error", (e) => res.destroy(e));
    answer.pipe(res);
  });
  up.on("error", (e) => (res.headersSent ? res.destroy(e) : res.writeHead(502).end(e.message)));
  res.on("close", () => up.destroy());
  req.pipe(up);
}).listen(PORT, () => console.log(`http://localhost:${PORT} -> 3000`));
