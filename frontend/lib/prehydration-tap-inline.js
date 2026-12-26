// @ts-check
/**
 * Module:   prehydration-tap-inline
 * Purpose:  A tap on a button the server drew, before React runs it, is not
 *           lost: the page remembers it and presses the button once React owns
 *           it. For a button marked `data-replay-tap` only.
 * Why:      The button is on the screen as soon as the HTML arrives, but it
 *           does nothing until the JavaScript has loaded, and the browser does
 *           not keep the tap. Measured 23/12 on a business page, in WebKit
 *           (iPhone 13) and Chromium: with the scripts 2 s late, a tap on the
 *           photo was dropped every time; a second tap opened it. In CI it
 *           was the WebKit flake of e2e/flows/06-lightbox.spec.ts (#7302).
 * Rules:    - only a real tap (isTrusted), only on a marked button React does
 *             not own yet;
 *           - the last tap wins: any later tap, anywhere, drops the held one;
 *           - after MAX_WAIT_MS, or a scroll of MAX_SCROLL_PX, the tap is
 *             forgotten, so nothing opens on a visitor who has moved on.
 * Does NOT: hold links or form submits (the browser runs those itself), typed
 *           text (lib/prehydration-capture-inline.js), or a button without the
 *           mark. DO NOT mark a button that saves, sends, orders or deletes: a
 *           delayed press there is worse than a second tap.
 * Related:  components/ImageGallery.jsx and the main phone buttons (grep
 *           data-replay-tap; e2e/flows/87-finger-tap-main-buttons.spec.ts);
 *           __tests__/PrehydrationTap.test.js; e2e/flows/85-tap-before-ready.spec.ts.
 * History:  MEH-4467 (creation, 23/12).
 *
 * CSP: script-src already allows 'unsafe-inline' (next.config.js).
 */

export const MAX_WAIT_MS = 5000;
export const MAX_SCROLL_PX = 100;

// The bubble listener on window runs after React's own: a tap that React
// answered by itself (it hydrates the tapped part on the spot) is not pressed
// again. When React could not, it stops the event, so the tap stays held.
export const PREHYDRATION_TAP_SCRIPT = `(function(){var held=null,timer=0;function owned(el){return Object.keys(el).some(function(k){return k.indexOf("__reactProps$")===0})}function drop(){held=null;clearInterval(timer)}function look(){if(!held)return;var el=held.el;if(!el.isConnected||Date.now()-held.at>${MAX_WAIT_MS}||Math.abs(window.scrollY-held.y)>${MAX_SCROLL_PX})return drop();if(owned(el)){drop();el.click()}}document.addEventListener("click",function(e){if(!e.isTrusted)return;drop();var el=e.target&&e.target.closest&&e.target.closest("[data-replay-tap]");if(!el||owned(el))return;held={el:el,at:Date.now(),y:window.scrollY};timer=setInterval(look,50)},true);window.addEventListener("click",function(){if(held&&owned(held.el))drop()})})();`;
