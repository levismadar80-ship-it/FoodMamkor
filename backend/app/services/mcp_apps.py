"""
Module:   mcp_apps
Purpose:  The MCP Apps view (the `io.modelcontextprotocol/ui` extension) for
          search_businesses: a `ui://` HTML resource that hosts which support
          MCP Apps (Claude, ChatGPT, VS Code) render as business cards in the
          chat, instead of showing the JSON result.
Touches:  nothing: a constant HTML page. The host fills it from the tool's
          structuredContent over postMessage; the page never fetches.
Does NOT: import the SDK (services/mcp_sdk.py serves it), add copy: every
          label is an existing he.json value (tests/test_meh2109_mcp_apps.py
          holds them equal).
Related:  https://github.com/modelcontextprotocol/ext-apps (spec 2026-01-26) ·
          mcp/server/apps.py in the installed SDK (the constants below).
History:  MEH-2109 phase 2 (07/12/2026).
"""

import json
from typing import Any

EXTENSION_ID = "io.modelcontextprotocol/ui"
APP_MIME_TYPE = "text/html;profile=mcp-app"
RESULTS_URI = "ui://mehamakor/businesses.html"

# he.json key -> the value used in the view. Copied, not new copy.
LABEL_KEYS = {
    "delivery": "auth.register.producer.fields.fulfilment.delivery",
    "pickup": "producer.detail.order_sheet.pickup",
    "verified": "producer.badge.verified_label",
    "all": "holiday_pages.back_to_hub",
    "reviews": "producer.detail.tabs.reviews_label",
}
LABELS = {
    "delivery": "משלוח",
    "pickup": "איסוף עצמי",
    "verified": "מאומת",
    "all": "לכל בתי העסק",
    "reviews": "ביקורות",
}

# Images are Cloudinary URLs; the host's sandbox blocks every other origin.
RESOURCE_META: dict[str, Any] = {
    "ui": {
        "csp": {"resourceDomains": ["https://res.cloudinary.com"]},
        "prefersBorder": False,
    }
}

TOOL_META: dict[str, Any] = {"ui": {"resourceUri": RESULTS_URI}}

_HTML = """<!DOCTYPE html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>מהמקור</title>
<style>
:root{--green:#2e6853;--cream:#F5F0E8;--ink:#1f2a24;--muted:#5b6660;--card:#fff}
@media (prefers-color-scheme:dark){:root{--card:#1e2421;--ink:#eef0ec;--muted:#a9b3ad;--cream:#141816}}
*{box-sizing:border-box}
body{margin:0;padding:8px;font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;color:var(--ink);background:transparent}
.list{display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}
.card{display:flex;gap:10px;padding:10px;border-radius:12px;background:var(--card);border:1px solid rgba(46,104,83,.18)}
.thumb{flex:none;width:64px;height:64px;border-radius:10px;object-fit:cover;background:var(--cream)}
.body{min-width:0;flex:1}
.name{margin:0;font-size:15px;font-weight:600;line-height:1.3}
.name a{color:var(--green);text-decoration:none;cursor:pointer}
.name a:hover{text-decoration:underline}
.meta{margin:2px 0 0;font-size:13px;color:var(--muted)}
.chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.chip{font-size:12px;padding:1px 8px;border-radius:999px;background:var(--cream);color:var(--green)}
.more{display:inline-block;margin-top:10px;font-size:14px;color:var(--green);cursor:pointer;text-decoration:underline}
</style>
</head>
<body>
<div class="list" id="list"></div>
<a class="more" id="more" hidden></a>
<script>
(function(){
  var L = __LABELS__;
  var nextId = 1, pending = {};
  function post(msg){ window.parent.postMessage(msg, "*"); }
  function request(method, params){
    var id = nextId++;
    post({jsonrpc:"2.0", id:id, method:method, params:params});
    return new Promise(function(resolve){ pending[id] = resolve; });
  }
  function notify(method, params){ post({jsonrpc:"2.0", method:method, params:params||{}}); }
  function openLink(url){
    if (typeof url === "string" && url.indexOf("https://") === 0) request("ui/open-link", {url:url});
  }
  function el(tag, cls, text){
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = String(text);
    return n;
  }
  function link(text, url, cls){
    var a = el("a", cls, text);
    if (typeof url === "string" && url.indexOf("https://") === 0) a.href = url;
    a.addEventListener("click", function(e){ e.preventDefault(); openLink(url); });
    return a;
  }
  function render(data){
    var list = document.getElementById("list");
    list.textContent = "";
    var results = (data && Array.isArray(data.results)) ? data.results : [];
    results.forEach(function(b){
      var card = el("div", "card");
      if (typeof b.image === "string" && b.image.indexOf("https://res.cloudinary.com/") === 0){
        var img = el("img", "thumb"); img.src = b.image; img.alt = ""; img.loading = "lazy";
        card.appendChild(img);
      }
      var body = el("div", "body");
      var h = el("p", "name"); h.appendChild(link(b.name || "", b.url, "")); body.appendChild(h);
      var line = [];
      if (b.city) line.push(b.city);
      if (b.rating != null) line.push("\\u2605 " + b.rating + " (" + (b.reviews_count || 0) + " " + L.reviews + ")");
      if (line.length) body.appendChild(el("p", "meta", line.join(" \\u00b7 ")));
      if (Array.isArray(b.categories) && b.categories.length) body.appendChild(el("p", "meta", b.categories.slice(0,3).join(", ")));
      var chips = el("div", "chips");
      if (b.verification === "verified") chips.appendChild(el("span", "chip", L.verified));
      if (b.delivers) chips.appendChild(el("span", "chip", L.delivery));
      if (b.offers_pickup) chips.appendChild(el("span", "chip", L.pickup));
      if (chips.childNodes.length) body.appendChild(chips);
      card.appendChild(body);
      list.appendChild(card);
    });
    var more = document.getElementById("more");
    var url = data && data.more_results_url;
    if (typeof url === "string" && url.indexOf("https://") === 0){
      more.textContent = L.all; more.href = url; more.hidden = false;
      more.onclick = function(e){ e.preventDefault(); openLink(url); };
    }
  }
  window.addEventListener("message", function(ev){
    if (ev.source !== window.parent) return;
    var m = ev.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (m.id != null && pending[m.id]){ pending[m.id](m.result); delete pending[m.id]; return; }
    // A host request (ui/resource-teardown, ping) expects an answer.
    if (m.id != null && m.method){ post({jsonrpc:"2.0", id:m.id, result:{}}); return; }
    if (m.method === "ui/notifications/tool-result" && m.params){
      render(m.params.structuredContent);
    }
  });
  new ResizeObserver(function(){
    notify("ui/notifications/size-changed", {height: document.documentElement.scrollHeight});
  }).observe(document.body);
  request("ui/initialize", {
    appInfo:{name:"mehamakor-businesses", version:"1.0.0"},
    appCapabilities:{},
    protocolVersion:"2026-01-26"
  }).then(function(){ notify("ui/notifications/initialized"); });
})();
</script>
</body>
</html>
"""

RESULTS_HTML = _HTML.replace("__LABELS__", json.dumps(LABELS, ensure_ascii=False))

# uri -> (html, resource _meta). What McpServer.ui_resources holds.
PUBLIC_UI_RESOURCES: dict[str, tuple[str, dict[str, Any]]] = {
    RESULTS_URI: (RESULTS_HTML, RESOURCE_META),
}
