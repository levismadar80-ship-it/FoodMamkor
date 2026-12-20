// @ts-check
/**
 * MEH-3164: the first-byte half of the pre-hydration capture.
 *
 * `lib/replay-prehydration-input.js` records text typed before React hydrates,
 * but it can only start once its client chunk evaluates. On a slow WebKit load
 * that is AFTER the visitor's keystroke and after React has attached its root
 * listeners: React holds the event while its tree is dehydrated, hydration
 * writes the rendered value ("") over the typed text, and the text is gone
 * before the module ever looks (measured 5/10 loads on /producers, MEH-3164).
 *
 * This script is inlined in the root layout's <head>, so it runs before any
 * chunk and before React. It records every TRUSTED input event on a field React
 * does not own yet into one shared WeakMap, which the module adopts. It never
 * writes to the DOM and never replays anything; the module does that.
 *
 * Rules mirror `onEarlyInput` in the module and must stay in step with it
 * (`__tests__/PrehydrationInputReplay.test.jsx` runs both against one map):
 *   - a field React does not own yet: remember its value (trusted or not —
 *     nothing but the browser and the visitor touch a dehydrated field);
 *   - a field React owns: a TRUSTED event means she typed after hydration, so
 *     her new text wins and the capture is dropped; an UNTRUSTED event is
 *     React re-dispatching the held keystroke as a clone onto the field it has
 *     just emptied, and must NOT drop the capture (that was the bug);
 *   - the exception to "trusted drops": an event this script already recorded
 *     is marked (PREHYDRATION_EVENT_MARK). React 19 can hydrate the field
 *     synchronously INSIDE that same trusted event's dispatch, so a later
 *     listener sees the field as owned and already emptied; the mark tells it
 *     this is the keystroke that was captured, not a new one.
 *
 * MEH-3080: a trusted keystroke on an owned field drops the capture, but React
 * attaches props to a node while rendering, BEFORE it commits, so a keystroke
 * in that window is owned yet reaches no state (React restores the rendered
 * value). One tick later, if the field is back at the rendered value and no newer
 * keystroke came, the text is captured again (`keep`; the module does the same).
 *
 * MEH-4710: it also records a trusted Enter on a field React does not own yet
 * (`m.enter`). React can hydrate synchronously inside that keydown; when the
 * hydration fails, React throws the server form away before the browser
 * submits it, so no submit event ever fires and the search is lost. Any submit
 * clears the record, and the module submits the replacement form only when
 * the record is still there and the old field is gone. Only this script can
 * see that keydown: the module's own listener registers after React's.
 *
 * Its listeners stay for the life of the page (an anonymous listener in an
 * inline script cannot be removed); after hydration it only drops captures on
 * trusted keystrokes, which costs one Object.keys per input event.
 *
 * CSP: script-src already allows 'unsafe-inline' (next.config.js).
 */

import { PREHYDRATION_CAPTURE_KEY, PREHYDRATION_EVENT_MARK } from "@/lib/prehydration-capture-key";

export { PREHYDRATION_CAPTURE_KEY, PREHYDRATION_EVENT_MARK };

// The key is written out, not interpolated: no value is spliced into code.
// PrehydrationInputReplay.test.jsx pins it to PREHYDRATION_CAPTURE_KEY.
export const PREHYDRATION_CAPTURE_SCRIPT = `(function(){var w=window,k="__mehPrehydrationCapture";if(w[k]||typeof WeakMap==="undefined")return;var m=new WeakMap();w[k]=m;var TT=["","text","email","search","tel","url","password"];function props(el){var ks=Object.keys(el);for(var i=0;i<ks.length;i++){if(ks[i].indexOf("__reactProps$")===0)return el[ks[i]]}return null}function keep(t,e){if(!t.isConnected)return;var v=t.value;t.__mehLastKeystroke=e;setTimeout(function(){if(t.__mehLastKeystroke!==e)return;t.__mehLastKeystroke=null;if(m.has(t)||!t.isConnected)return;var p=props(t);if(p&&p.value!=null&&typeof p.onChange==="function"&&String(p.value)===t.defaultValue&&t.value===String(p.value)&&v!==t.value){m.set(t,v);if(t.id)(m.ids||(m.ids=new Map())).set(t.id,t)}},0)}function owned(el){var ks=Object.keys(el);for(var i=0;i<ks.length;i++){if(ks[i].indexOf("__reactProps$")===0)return true}return false}document.addEventListener("input",function(e){var t=e.target;if(!t||(t.tagName!=="INPUT"&&t.tagName!=="TEXTAREA"))return;if(owned(t)){if(e.isTrusted&&!e.__mehPrehydrationEvent){m.delete(t);if(t.tagName==="TEXTAREA"||TT.indexOf((t.getAttribute("type")||"").toLowerCase())>=0)keep(t,e)}return}e.__mehPrehydrationEvent=1;m.set(t,t.value);if(t.id)(m.ids||(m.ids=new Map())).set(t.id,t)},true);document.addEventListener("keydown",function(e){var t=e.target;if(e.isTrusted&&e.key==="Enter"&&!e.isComposing&&e.keyCode!==229&&t&&t.tagName==="INPUT"&&t.form&&t.id&&!owned(t))m.enter={el:t,id:t.id,at:Date.now()}},true);document.addEventListener("submit",function(){delete m.enter},true)})();`;
