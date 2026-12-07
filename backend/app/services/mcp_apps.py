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
    "products": "producer.detail.tabs.products",
    "full_page": "recipes.detail.producer_cta_link",
}
LABELS = {
    "delivery": "משלוח",
    "pickup": "איסוף עצמי",
    "verified": "מאומת",
    "all": "לכל בתי העסק",
    "reviews": "ביקורות",
    "products": "מוצרים",
    "full_page": "לעמוד המלא של {name}",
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
/* Host values first (MCP Apps hostContext.styles.variables), ours as fallback. */
:root{color-scheme:light dark;--green:#2e6853;--cream:#F5F0E8;
  --bg:var(--color-background-primary,#fff);--ink:var(--color-text-primary,#1f2a24);
  --muted:var(--color-text-secondary,#5b6660);--line:var(--color-border-primary,rgba(46,104,83,.18));
  --font:var(--font-sans,system-ui,-apple-system,"Segoe UI",Arial,sans-serif)}
:root[data-theme=dark]{--cream:#24302a;--green-ink:#8cc5ad}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--cream:#24302a;--green-ink:#8cc5ad}}
*{box-sizing:border-box}
body{margin:0;padding:4px 0 8px;font-family:var(--font);color:var(--ink);background:transparent}
.list{display:flex;gap:10px;overflow-x:auto;scroll-snap-type:x mandatory;padding:4px 2px 8px;scrollbar-width:thin}
.card{flex:0 0 216px;scroll-snap-align:start;display:flex;flex-direction:column;border-radius:var(--border-radius-lg,14px);overflow:hidden;background:var(--bg);border:1px solid var(--line)}
.card.one{flex-basis:100%;max-width:360px}
.media{position:relative;overflow:hidden;aspect-ratio:4/3;width:100%;background:var(--cream);display:flex;align-items:center;justify-content:center;font-size:40px;font-weight:600;color:var(--green-ink,var(--green))}
.media img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.body{padding:10px 12px 12px;display:flex;flex-direction:column;gap:3px;min-width:0}
.name{margin:0;font-size:15px;font-weight:600;line-height:1.3}
.name a{color:var(--green-ink,var(--green));text-decoration:none;cursor:pointer}
.name a:hover{text-decoration:underline}
.meta{margin:0;font-size:13px;line-height:1.35;color:var(--muted)}
.desc{margin:2px 0 0;font-size:13px;line-height:1.4;color:var(--ink);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
.chip{font-size:12px;padding:1px 8px;border-radius:999px;background:var(--cream);color:var(--green-ink,var(--green))}
.biz{max-width:420px}
.biz .media{aspect-ratio:16/9}
.biz .desc{-webkit-line-clamp:4}
.h{margin:12px 0 4px;font-size:14px;font-weight:600}
.products{list-style:none;margin:0;padding:0}
.products li{display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-top:1px solid var(--line);font-size:13px}
.products .price{flex:none;color:var(--muted)}
.btn{display:block;margin-top:12px;padding:9px 12px;border-radius:10px;background:var(--green);color:#fff;text-align:center;text-decoration:none;font-size:14px;font-weight:600;cursor:pointer}
.more{display:inline-block;margin:4px 2px 0;font-size:14px;color:var(--green-ink,var(--green));cursor:pointer;text-decoration:underline}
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
  function media(b){
    var box = el("div", "media");
    if (typeof b.image === "string" && b.image.indexOf("https://res.cloudinary.com/") === 0){
      var img = el("img"); img.src = b.image; img.alt = ""; img.loading = "lazy";
      // A broken photo falls back to the initial, never an empty frame.
      img.onerror = function(){ box.textContent = initial(b); };
      box.appendChild(img);
    } else {
      box.textContent = initial(b);
    }
    return box;
  }
  function initial(b){ return String(b.name || "").trim().charAt(0); }
  function price(p){
    if (!p || typeof p.min !== "number") return "";
    return p.min + (p.max > p.min ? "\u2013" + p.max : "") + " \u20aa";
  }
  // get_business: one business, its photo, description and products.
  function renderBusiness(b){
    var list = document.getElementById("list");
    list.textContent = "";
    var card = el("div", "card one biz");
    card.appendChild(media(b));
    var body = el("div", "body");
    var h = el("p", "name"); h.appendChild(link(b.name || "", b.url, "")); body.appendChild(h);
    var line = [];
    if (b.city) line.push(b.city);
    if (b.rating != null) line.push("\u2605 " + b.rating + " (" + (b.reviews_count || 0) + " " + L.reviews + ")");
    if (line.length) body.appendChild(el("p", "meta", line.join(" \u00b7 ")));
    if (b.description) body.appendChild(el("p", "desc", b.description));
    body.appendChild(chipsFor(b));
    var products = Array.isArray(b.products) ? b.products.slice(0, 6) : [];
    if (products.length){
      body.appendChild(el("p", "h", L.products));
      var ul = el("ul", "products");
      products.forEach(function(p){
        var li = el("li");
        li.appendChild(el("span", "", p.name || ""));
        var pr = el("span", "price", price(p.price));
        pr.dir = "ltr";  // keeps «18–24 ₪» in order inside RTL text
        li.appendChild(pr);
        ul.appendChild(li);
      });
      body.appendChild(ul);
    }
    var cta = link(L.full_page.replace("{name}", b.name || ""), b.url, "btn");
    if (cta.href) body.appendChild(cta);
    card.appendChild(body);
    list.appendChild(card);
  }
  function chipsFor(b){
    var chips = el("div", "chips");
    if (b.verification === "verified") chips.appendChild(el("span", "chip", L.verified));
    if (b.delivers || (b.delivery && b.delivery.delivers)) chips.appendChild(el("span", "chip", L.delivery));
    if (b.offers_pickup) chips.appendChild(el("span", "chip", L.pickup));
    return chips;
  }
  function render(data){
    if (data && !Array.isArray(data.results) && Array.isArray(data.products)) return renderBusiness(data);
    var list = document.getElementById("list");
    list.textContent = "";
    var results = (data && Array.isArray(data.results)) ? data.results : [];
    results.forEach(function(b){
      var card = el("div", results.length === 1 ? "card one" : "card");
      card.appendChild(media(b));
      var body = el("div", "body");
      var h = el("p", "name"); h.appendChild(link(b.name || "", b.url, "")); body.appendChild(h);
      var line = [];
      if (b.city) line.push(b.city);
      if (b.rating != null) line.push("\u2605 " + b.rating + " (" + (b.reviews_count || 0) + " " + L.reviews + ")");
      if (line.length) body.appendChild(el("p", "meta", line.join(" \u00b7 ")));
      if (Array.isArray(b.categories) && b.categories.length) body.appendChild(el("p", "meta", b.categories.slice(0,3).join(", ")));
      if (b.description) body.appendChild(el("p", "desc", b.description));
      var chips = chipsFor(b);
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
  // The host's theme and design tokens (hostContext), so the cards look
  // like the chat around them. Only CSS custom properties are taken.
  function applyHost(ctx){
    if (!ctx) return;
    var root = document.documentElement;
    if (ctx.theme === "dark" || ctx.theme === "light"){
      root.setAttribute("data-theme", ctx.theme);
      // Hosts send colours as light-dark(); this picks the right half.
      root.style.colorScheme = ctx.theme;
    }
    var fonts = ctx.styles && ctx.styles.css && ctx.styles.css.fonts;
    if (typeof fonts === "string" && !document.getElementById("host-fonts")){
      var st = el("style", "", fonts); st.id = "host-fonts"; document.head.appendChild(st);
    }
    var vars = ctx.styles && ctx.styles.variables;
    if (vars && typeof vars === "object"){
      Object.keys(vars).forEach(function(k){
        if (/^--[a-z0-9-]+$/.test(k) && typeof vars[k] === "string") root.style.setProperty(k, vars[k]);
      });
    }
  }
  window.addEventListener("message", function(ev){
    if (ev.source !== window.parent) return;
    var m = ev.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (m.id != null && pending[m.id]){ pending[m.id](m.result); delete pending[m.id]; return; }
    // A host request (ui/resource-teardown, ping) expects an answer.
    if (m.id != null && m.method){ post({jsonrpc:"2.0", id:m.id, result:{}}); return; }
    if (m.method === "ui/notifications/host-context-changed" && m.params){ applyHost(m.params); return; }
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
  }).then(function(result){
    applyHost(result && result.hostContext);
    notify("ui/notifications/initialized");
  });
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
