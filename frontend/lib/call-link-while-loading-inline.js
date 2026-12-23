// @ts-check
/**
 * MEH-4300: a tap on a phone number (or an email address) while the page is
 * still arriving must not cost the visitor the page.
 *
 * To the browser such a link is a navigation, and starting one while the
 * document is still being read makes Chromium drop the rest of it. Nothing
 * replaces the page, since the phone app opens beside it: she comes back from
 * the call to half a page whose buttons do nothing, because React needs the
 * end of the document to start («Connection closed.», React #412).
 *
 * So the call waits for the end of the document, and at most WAIT_MS (under the
 * 1.2 s after which ContactCard and ShareSiteActions decide that no mail app
 * opened): past that she gets her call and the browser does what it did
 * before. Inlined in the root layout's <head>, because this happens before any
 * chunk has run. A link with a target of its own never cuts the page.
 *
 * It listens before React (capture), since React stops a click that lands on a
 * part it has not hydrated yet. A handler that cancels the click after it
 * still wins: its preventDefault is noted, and then there is no call.
 *
 * CSP: script-src already allows 'unsafe-inline' (next.config.js).
 */
export const CALL_LINK_WHILE_LOADING_SCRIPT = `(function(){var d=document,WAIT_MS=1000,timer,go;d.addEventListener("click",function(e){if(d.readyState!=="loading"||e.defaultPrevented)return;var t=e.target,a=t&&t.closest&&t.closest("a[href]");if(!a||!/^(tel|mailto|sms):/i.test(a.getAttribute("href"))||(a.target&&a.target!=="_self"))return;e.preventDefault();var no=false;e.preventDefault=function(){no=true};if(go){clearTimeout(timer);d.removeEventListener("DOMContentLoaded",go)}go=function(){clearTimeout(timer);d.removeEventListener("DOMContentLoaded",go);go=null;if(!no)location.href=a.href};d.addEventListener("DOMContentLoaded",go);timer=setTimeout(go,WAIT_MS)},true)})();`;
