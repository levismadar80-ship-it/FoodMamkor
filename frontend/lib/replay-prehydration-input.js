// @ts-check
/**
 * MEH-2602: typing that lands before hydration must not be silently dropped.
 *
 * Every server-rendered field (footer newsletter, contact form, forgot-password,
 * search boxes) is a controlled input whose state starts at "". React ignores
 * input events that fire before it hydrates (facebook/react#12955) and does not
 * reset the DOM either, so after hydration the visitor SEES her text while
 * React state still holds "" — submit then reads empty, and the next unrelated
 * re-render wipes the field. Browser autofill that runs before the bundle hits
 * the same gap.
 *
 * The fix replays the gap: any controlled text field whose live value differs
 * from the value React rendered gets one synthetic `input` event, so its own
 * onChange runs and state catches up. React's value tracker swallows an
 * event whose value it believes unchanged, so the tracker is first moved off
 * the value through the instance setter, then the real value is written back
 * through the prototype setter — the same sequence Testing Library uses.
 *
 * A textarea is worse: React 18 rewrites its value during hydration, so the
 * typed text is gone from the DOM by the time any effect runs. That case is
 * covered by capturing values when this module is evaluated and from input
 * events until the last replay pass, then replaying the captured value. The
 * capture assumes this module evaluates before hydration reaches the field —
 * true for a chunk the root layout imports, unverified for every bundling
 * order. The App Router runs React 19, which leaves the DOM value alone, so
 * there the capture is a backstop and the DOM value alone is enough.
 *
 * MEH-3164: on a slow WebKit load this chunk evaluated after the keystroke and
 * after hydration had already emptied the field, so the capture now starts in
 * an inline <head> script (lib/prehydration-capture-inline.js) and this module
 * adopts its map. Captures also survive the replay that applies them — see
 * replayPrehydrationInput.
 *
 * Industry precedent: kurtextrem.de/posts/replay-input-after-hydration; React's
 * own (flag-gated) enableHydrationChangeEvent does the same at hydration commit.
 */

import { PREHYDRATION_CAPTURE_KEY, PREHYDRATION_EVENT_MARK } from "@/lib/prehydration-capture-key";

const TEXT_TYPES = new Set(["", "text", "email", "search", "tel", "url", "password"]);

function isTextField(el) {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && TEXT_TYPES.has((el.getAttribute("type") || "").toLowerCase());
}

// MEH-3164: shared with the <head> script (lib/prehydration-capture-inline.js),
// which starts recording from the first byte — before this chunk evaluates.
const globalScope = /** @type {any} */ (typeof window !== "undefined" ? window : null);
const captured = /** @type {WeakMap<Element, string>} */ (
  globalScope?.[PREHYDRATION_CAPTURE_KEY] || new WeakMap()
);
if (globalScope) globalScope[PREHYDRATION_CAPTURE_KEY] = captured;
// When a capture first matched React state, and how often it was replayed.
const matchedAt = new WeakMap();
const replays = new WeakMap();
// MEH-4710: fields seen owned by React. React 19 deletes `__reactProps$` from
// a node it removes, so a removed field no longer shows it was ever owned.
const everOwned = new WeakSet();
let capturing = false;

/** A capture that has matched state this long is consumed (ms). */
export const SETTLE_MS = 1000;
/** An onChange that rewrites the text never matches; stop after this many. */
const MAX_REPLAYS = 3;

/**
 * MEH-4710: the captured fields by id, so a capture can follow its field when
 * React replaces the element. A hydration error (a mismatch, or a browser
 * extension editing the page) makes React 19 throw the server HTML of that
 * boundary away and render it again on the client: the field she typed into
 * is removed, a new empty one takes its place, and a capture keyed by the old
 * element never reached it. Measured on WebKit, local production build with
 * one changed text in the /producers HTML: 5 of 16 loads lost the term and
 * Enter searched for nothing. Kept on the shared map, because the <head>
 * script records into it too.
 */
function capturedIds() {
  const shared = /** @type {any} */ (captured);
  if (!shared.ids) shared.ids = new Map();
  return /** @type {Map<string, Element>} */ (shared.ids);
}

function remember(el) {
  if (!el || !isTextField(el)) return;
  captured.set(el, el.value);
  if (el.id) capturedIds().set(el.id, el);
}

function forget(el) {
  captured.delete(el);
  matchedAt.delete(el);
  replays.delete(el);
}

/** The one text field in the page with this id, or null (none, or two). */
function onlyFieldWithId(doc, id) {
  let found = null;
  for (const el of doc.querySelectorAll("input, textarea")) {
    if (el.id !== id) continue;
    if (found) return null;
    found = el;
  }
  return found && isTextField(found) ? found : null;
}

/**
 * MEH-4710: moves the capture of a field a failed hydration threw away to the
 * field that took its place (same id, the only one in the page). A field she has typed into
 * since then is not overwritten: her trusted keystroke there dropped the old
 * capture (onEarlyInput).
 */
function carryToReplacements() {
  if (typeof document === "undefined") return;
  const ids = capturedIds();
  for (const [id, old] of ids) {
    if (!captured.has(old)) {
      ids.delete(id);
      continue;
    }
    if (old.isConnected) continue;
    // A field React removed in a commit (a client navigation: she left the
    // view) has lost `__reactProps$` (React's detachDeletedInstance) and was
    // seen owned by a pass; its text must not land in the next page's field.
    // A field thrown away by a failed hydration never went through a commit:
    // it either was never claimed or still carries the props React set while
    // hydrating it (a mismatch AFTER the field in the tree). Both are carried.
    // The fast pass visits every captured field every 50 ms, so an owned field
    // is marked long before she can navigate away.
    if (everOwned.has(old) && !reactProps(old)) {
      forget(old);
      ids.delete(id);
      continue;
    }
    const next = onlyFieldWithId(document, id);
    if (!next || captured.has(next)) continue;
    // She already typed into the new field (before this module heard it):
    // her newer text is not overwritten.
    const props = reactProps(next);
    if (props && props.value != null && next.value !== String(props.value)) continue;
    captured.set(next, /** @type {string} */ (captured.get(old)));
    forget(old);
    ids.set(id, next);
  }
}

/** MEH-4710: how long after the keydown a lost Enter is still submitted. */
const LOST_ENTER_MS = 5000;

/**
 * MEH-4710: submits the search an Enter asked for when a failed hydration
 * threw its form away first. The <head> script records a trusted Enter on a
 * field React does not own yet (`enter` on the shared map) and drops it on any
 * submit. If the record is still there once the old field is gone and the
 * field that took its place sits in a form React owns, the browser never
 * submitted: submit that form, once. Its text was carried over earlier in the
 * same pass. Measured on WebKit, one changed text in the /producers HTML,
 * Enter right after typing: 24 of 48 searches lost before, 0 of 48 after.
 */
function submitLostEnter() {
  if (typeof document === "undefined") return;
  const shared = /** @type {any} */ (captured);
  const pending = shared.enter;
  if (!pending) return;
  const old = pending.el;
  // Too late to be what she meant, or a field a client navigation removed.
  if (Date.now() - pending.at > LOST_ENTER_MS || (everOwned.has(old) && !reactProps(old))) {
    delete shared.enter;
    return;
  }
  // Still in the page: the browser submits it itself, or the Enter was cancelled.
  if (old.isConnected) return;
  const form = onlyFieldWithId(document, pending.id)?.form;
  if (!form || !reactProps(form) || typeof form.requestSubmit !== "function") return;
  delete shared.enter;
  form.requestSubmit();
}

/**
 * The props React rendered this field with, or null for a field React does not
 * own (third-party widgets) or has not hydrated yet. `__reactProps$<random>` is
 * how React DOM links a node to its props in 17, 18 and 19.
 */
function reactProps(el) {
  const key = Object.keys(el).find((name) => name.startsWith("__reactProps$"));
  return key ? el[key] : null;
}

/** Exported for tests only: jsdom cannot dispatch a trusted event. */
export function onEarlyInput(event) {
  if (!reactProps(event.target)) {
    event[PREHYDRATION_EVENT_MARK] = 1;
    remember(event.target);
    return;
  }
  everOwned.add(event.target);
  // A field React owns. A trusted event is the visitor typing after
  // hydration — her new text wins over anything captured. An UNTRUSTED one is
  // React re-dispatching a held keystroke as a clone onto the field hydration
  // just emptied (MEH-3164); dropping the capture on it lost the text.
  //
  // MEH-3164 (19/11): a trusted event can ALSO be the pre-hydration keystroke
  // itself. React 19 hydrates the blocked target synchronously inside that
  // dispatch, so a listener behind React's sees it owned and emptied. The
  // <head> script (or this listener, if it ran first) marked such an event
  // while the field was still unowned. Measured on WebKit, local production
  // build: 5 of 6 /producers loads lost the text this way.
  if (event.isTrusted && !event[PREHYDRATION_EVENT_MARK]) {
    forget(event.target);
    // MEH-4710: she kept typing after a lost Enter; what she types now is a
    // new search, so the Enter is not submitted for her.
    const pending = /** @type {any} */ (captured).enter;
    if (pending && pending.id && pending.id === event.target.id) delete /** @type {any} */ (captured).enter;
    // MEH-4710: she typed into the field that replaced a removed one; the
    // removed field's capture must not be carried over her new text.
    const id = event.target.id;
    const old = id ? capturedIds().get(id) : null;
    if (old && old !== event.target && !old.isConnected) {
      forget(old);
      capturedIds().delete(id);
    }
    keepIfReactLostIt(event);
  }
}

/**
 * MEH-3080: React attaches its props to a server-rendered node while it
 * renders the tree, BEFORE it commits. A keystroke in that window finds the
 * node "owned", but its onChange sets state on a tree not mounted yet, and
 * React then restores the rendered value over the text. The drop above must not
 * be the end of it: one tick later, if the field is back at the rendered value
 * and no newer keystroke has arrived, the text was lost, so it is captured again
 * for the replay passes that start once hydration commits. If React took the
 * keystroke, the field keeps the text and nothing is captured.
 * Mirrored in lib/prehydration-capture-inline.js.
 * @param {any} event
 */
function keepIfReactLostIt(event) {
  const el = event.target;
  if (!isTextField(el) || !el.isConnected) return;
  const typed = el.value;
  el.__mehLastKeystroke = event;
  setTimeout(() => {
    if (el.__mehLastKeystroke !== event) return;
    el.__mehLastKeystroke = null;
    if (captured.has(el) || !el.isConnected) return;
    const props = reactProps(el);
    if (!props || props.value == null || typeof props.onChange !== "function") return;
    // Only a field the app has not committed yet: its rendered value is still
    // the server-rendered one. A field whose state already moved off it, and
    // an onChange that rejects or rewrites a character later, are not this window.
    if (String(props.value) !== el.defaultValue) return;
    if (el.value !== String(props.value) || typed === el.value) return;
    // MEH-4710 carry: the id is recorded too, so a hydration error that
    // replaces this field next moves the text to the new one.
    captured.set(el, typed);
    if (el.id) capturedIds().set(el.id, el);
  }, 0);
}

/**
 * A submit reads the field (ProducersClient: MEH-3153). If a commit emptied it
 * after the visitor typed and no pass has run since, restore it first, then let
 * the form own its fields: a form that clears itself after sending is never
 * refilled from an old capture.
 */
function onSubmit(event) {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  restoreTypedBeforeSubmit(form);
}

/**
 * Call first in a submit handler that reads its fields (ProducersClient).
 * WebKit, 17/12 (spec 17): an Enter on a field React does not own yet reaches
 * onSubmit above while the field is unowned, so its capture is kept; React then
 * hydrates synchronously inside the same dispatch, the commit writes the
 * rendered "" over the text, and the handler read "". Restoring here, where the
 * field is owned, puts the typed text back before the read.
 * @param {HTMLFormElement} form
 */
export function restoreTypedBeforeSubmit(form) {
  replayPrehydrationInput(form);
  // A field React does not own yet keeps its capture: a submit before
  // hydration is held and re-dispatched by React, and the field it reads may
  // be emptied by then.
  for (const el of form.querySelectorAll("input, textarea")) {
    if (reactProps(el)) forget(el);
  }
}

/**
 * MEH-3080: the text typed before hydration into the field with this id that
 * no replay has consumed yet, or "" (none, or on the server). A component that
 * would stop rendering that field once it hydrates (ProducersClient's fallback
 * search, which gives way to the Header's) reads this first, so the field she
 * typed into stays until she submits it instead of vanishing with her text.
 * @param {string} id
 * @returns {string}
 */
export function typedBeforeHydration(id) {
  if (!globalScope) return "";
  const el = capturedIds().get(id);
  const text = el ? captured.get(el) : undefined;
  return typeof text === "string" ? text : "";
}

/** Starts recording pre-hydration values. Runs once at module evaluation. */
export function startPrehydrationCapture() {
  if (typeof document === "undefined" || capturing) return;
  capturing = true;
  const fields = /** @type {NodeListOf<HTMLInputElement | HTMLTextAreaElement>} */ (
    document.querySelectorAll("input, textarea")
  );
  for (const el of fields) {
    if (!captured.has(el) && el.value !== el.defaultValue) remember(el);
  }
  document.addEventListener("input", onEarlyInput, true);
  document.addEventListener("submit", onSubmit, true);
}

/** Stops recording. The component calls it after its last replay pass. */
export function stopPrehydrationCapture() {
  if (!capturing) return;
  capturing = false;
  document.removeEventListener("input", onEarlyInput, true);
  document.removeEventListener("submit", onSubmit, true);
  capturedIds().clear(); // MEH-4710: no carry after the last pass; drop the nodes
  delete /** @type {any} */ (captured).enter;
}

startPrehydrationCapture();

function keepCaret(el, write) {
  let range = null;
  try {
    if (el.ownerDocument.activeElement === el) range = [el.selectionStart, el.selectionEnd];
  } catch {
    // email/number inputs have no selection API — nothing to keep
  }
  write();
  if (range && range[0] != null) el.setSelectionRange(range[0], range[1]);
}

/** Counts a capture that already matches state; consumes it once settled. */
function settle(el, now) {
  if (!matchedAt.has(el)) matchedAt.set(el, now);
  else if (now - matchedAt.get(el) >= SETTLE_MS) forget(el);
}

/** Fires one input event so the field's own onChange sees `typed`. */
function writeThroughOnChange(el, rendered, typed) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setNative = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (!setNative) return false;
  keepCaret(el, () => {
    el.value = rendered; // instance setter: React's tracker now holds the rendered value
    setNative.call(el, typed); // prototype setter: DOM holds `typed`, tracker does not
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return true;
}

/** One field of a pass. True when it was replayed. */
function replayField(el, now) {
  if (!isTextField(el) || el.disabled || el.readOnly) return false;
  const props = reactProps(el);
  if (props) everOwned.add(el);
  if (props?.value === null || props?.value === undefined || typeof props.onChange !== "function") return false;
  const hasCapture = captured.has(el);
  const typed = hasCapture ? /** @type {string} */ (captured.get(el)) : el.value;
  const rendered = String(props.value);
  if (typed === rendered) {
    // a prefilled field she cleared is "" ≠ "x", and replays below
    if (hasCapture) settle(el, now);
    return false;
  }
  if (!hasCapture) return writeThroughOnChange(el, rendered, typed);
  matchedAt.delete(el);
  const count = (replays.get(el) || 0) + 1;
  if (count > MAX_REPLAYS) {
    forget(el);
    return false;
  }
  replays.set(el, count);
  return writeThroughOnChange(el, rendered, typed);
}

/**
 * Replays pre-hydration edits inside `root`. Returns the number of fields
 * replayed (for tests; callers ignore it).
 *
 * Only a CONTROLLED field React already owns is touched, and only when the
 * text the visitor typed differs from the value React rendered — so uncontrolled
 * fields keep their own DOM value untouched and a field not yet hydrated is left
 * for the next pass.
 *
 * MEH-3164: a captured value is NOT consumed by the replay that applies it. A
 * commit after hydration can write the rendered "" back over the field (seen on
 * WebKit), and a consumed capture left every later pass seeing DOM == state ==
 * "". The capture is consumed once state has matched it for SETTLE_MS, after
 * MAX_REPLAYS, on a trusted keystroke after hydration, or when its form submits.
 *
 * @param {ParentNode | null} [root]
 * @param {{ now?: number, capturedOnly?: boolean }} [options]
 */
export function replayPrehydrationInput(
  root = typeof document !== "undefined" ? document : null,
  { now = Date.now(), capturedOnly = false } = {},
) {
  if (!root) return 0;
  carryToReplacements();
  let replayed = 0;
  const fields = /** @type {NodeListOf<HTMLInputElement | HTMLTextAreaElement>} */ (
    root.querySelectorAll("input, textarea")
  );
  for (const el of fields) {
    if (capturedOnly && !captured.has(el)) continue;
    if (replayField(el, now)) replayed += 1;
  }
  submitLostEnter();
  return replayed;
}
