/**
 * MEH-2602: text typed into a server-rendered field before hydration reaches
 * React state. Real hydration (renderToString + hydrateRoot), not a mock: the
 * bug only exists in the gap between the two. Run against BOTH Reacts — the
 * App Router renders with Next's vendored React 19 canary, and the installed
 * react is what the rest of the suite uses. Until MEH-1522 that was react@18,
 * which lost the text differently (it also wiped a textarea's DOM value during
 * hydration); since MEH-1522 it is react@19 too, and both rows still run.
 * `next/dist/compiled/react*` are Next-internal paths, verified on next@16.3.3
 * (React 19.3 canary) — if an upgrade moves them, the import fails here, which
 * is a test-setup break, not a product regression.
 */
import { describe, it, expect, vi } from "vitest";
import * as React18 from "react";
import { renderToString as render18 } from "react-dom/server";
import { hydrateRoot as hydrate18, createRoot as create18 } from "react-dom/client";
import * as React19 from "next/dist/compiled/react";
import { renderToString as render19 } from "next/dist/compiled/react-dom/server.browser";
import { hydrateRoot as hydrate19, createRoot as create19 } from "next/dist/compiled/react-dom/client";
import { replayPrehydrationInput, restoreTypedBeforeSubmit, startPrehydrationCapture, stopPrehydrationCapture, onEarlyInput, SETTLE_MS, typedBeforeHydration } from "@/lib/replay-prehydration-input";
import { PREHYDRATION_CAPTURE_KEY, PREHYDRATION_CAPTURE_SCRIPT, PREHYDRATION_EVENT_MARK } from "@/lib/prehydration-capture-inline";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const RUNTIMES = [
  { name: "React 19 (App Router)", React: React19, renderToString: render19, hydrateRoot: hydrate19, createRoot: create19 },
  { name: "React (installed)", React: React18, renderToString: render18, hydrateRoot: hydrate18, createRoot: create18 },
];

describe.each(RUNTIMES)("replayPrehydrationInput — $name", ({ React, renderToString, hydrateRoot, createRoot }) => {
  const h = React.createElement;
  let seen = {};
  let emailChanges = 0;
  const report = (state) => {
    seen = state;
  };

  function Form() {
    const [email, setEmail] = React.useState("");
    const [msg, setMsg] = React.useState("");
    const [city, setCity] = React.useState("חיפה");
    const [agree, setAgree] = React.useState(false);
    React.useEffect(() => report({ email, msg, agree, city }));
    return h(
      "form",
      null,
      h("input", {
        id: "email",
        type: "email",
        value: email,
        onChange: (event) => {
          emailChanges += 1;
          setEmail(event.target.value);
        },
      }),
      h("input", { id: "free", type: "text", defaultValue: "" }),
      h("button", { id: "reset", "aria-label": "reset", type: "button", onClick: () => setEmail("") }),
      h("input", { id: "city", type: "text", value: city, onChange: (event) => setCity(event.target.value) }),
      h("textarea", { id: "msg", value: msg, onChange: (event) => setMsg(event.target.value) }),
      h("input", { id: "agree", type: "checkbox", checked: agree, onChange: (event) => setAgree(event.target.checked) }),
    );
  }

  async function hydrateAfterTyping(typed) {
    const container = document.createElement("div");
    container.innerHTML = renderToString(h(Form));
    document.body.append(container);
    emailChanges = 0;
    stopPrehydrationCapture();
    window[PREHYDRATION_CAPTURE_KEY].ids?.clear(); // MEH-4710: each test is a page load
    startPrehydrationCapture(); // the page-load capture, re-armed per test
    // Real typing: the DOM value changes and an input event fires that React,
    // not yet attached, never hears.
    for (const [id, value] of Object.entries(typed)) {
      const el = container.querySelector(`#${id}`);
      el.value = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    let root;
    await React.act(async () => {
      root = hydrateRoot(container, h(Form));
    });
    return { container, root };
  }

  it("control: without the replay, React state misses text typed before hydration", async () => {
    const { container, root } = await hydrateAfterTyping({ email: "early@example.com" });
    expect(container.querySelector("#email").value).toBe("early@example.com");
    expect(seen.email).toBe("");
    React.act(() => root.unmount());
  });

  it("replays typed input and textarea values into state", async () => {
    const { container, root } = await hydrateAfterTyping({ email: "early@example.com", msg: "שלום" });
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(container);
    });
    expect(count).toBe(2);
    expect(seen).toEqual({ email: "early@example.com", msg: "שלום", agree: false, city: "חיפה" });
    expect(container.querySelector("#email").value).toBe("early@example.com");
    expect(container.querySelector("#msg").value).toBe("שלום");
    React.act(() => root.unmount());
  });

  it("leaves untouched fields alone and is a no-op on a second pass", async () => {
    const { container, root } = await hydrateAfterTyping({ msg: "x" });
    let first;
    let second;
    await React.act(async () => {
      first = replayPrehydrationInput(container);
    });
    await React.act(async () => {
      second = replayPrehydrationInput(container);
    });
    expect(first).toBe(1);
    expect(second).toBe(0);
    expect(seen.email).toBe("");
    React.act(() => root.unmount());
  });

  it("never re-fires onChange for a field React heard typed after hydration", async () => {
    const { container, root } = await hydrateAfterTyping({});
    await React.act(async () => {
      replayPrehydrationInput(container); // first pass: nothing to do
    });
    const el = container.querySelector("#email");
    const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    await React.act(async () => {
      setNative.call(el, "late@example.com");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(seen.email).toBe("late@example.com");
    expect(emailChanges).toBe(1);
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(container); // the late pass
    });
    expect(count).toBe(0);
    expect(emailChanges).toBe(1);
    React.act(() => root.unmount());
  });

  it("leaves an uncontrolled field's DOM value alone", async () => {
    const { container, root } = await hydrateAfterTyping({ free: "own text" });
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(container);
    });
    expect(count).toBe(0);
    expect(container.querySelector("#free").value).toBe("own text");
    React.act(() => root.unmount());
  });

  it("replays a prefilled field the visitor cleared before hydration", async () => {
    const { container, root } = await hydrateAfterTyping({ city: "" });
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(container);
    });
    expect(count).toBe(1);
    expect(seen.city).toBe("");
    React.act(() => root.unmount());
  });

  it("does not replay text typed after hydration into a field the form then cleared", async () => {
    const { container, root } = await hydrateAfterTyping({});
    const el = container.querySelector("#email");
    const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    await React.act(async () => {
      setNative.call(el, "sent@example.com");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await React.act(async () => {
      container.querySelector("#reset").click(); // the form resets its state after submit — no input event
    });
    expect(seen.email).toBe("");
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(container); // a late pass
    });
    expect(count).toBe(0);
    expect(seen.email).toBe("");
    React.act(() => root.unmount());
  });
  // MEH-3164: what the WebKit run showed. React holds the keystroke while the
  // tree is dehydrated, hydration writes "" over the field, then React
  // re-dispatches the held event as an UNTRUSTED clone on the emptied field.
  // The old module dropped the capture on that clone, so every later pass saw
  // DOM == state == "" and the text was gone.
  it("keeps the capture through React's untrusted re-dispatch onto an emptied field (MEH-3164)", async () => {
    const { container, root } = await hydrateAfterTyping({ email: "early@example.com" });
    const el = container.querySelector("#email");
    const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    await React.act(async () => {
      setNative.call(el, ""); // hydration's write
      el.dispatchEvent(new Event("input", { bubbles: true })); // the clone (isTrusted: false)
    });
    expect(el.value).toBe("");
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(container);
    });
    expect(count).toBe(1);
    expect(seen.email).toBe("early@example.com");
    expect(el.value).toBe("early@example.com");
    React.act(() => root.unmount());
  });

  it("puts the text back when a commit right after the replay empties it (MEH-3164)", async () => {
    const { container, root } = await hydrateAfterTyping({ email: "early@example.com" });
    const t0 = 1_000_000;
    await React.act(async () => {
      replayPrehydrationInput(container, { now: t0 });
    });
    expect(seen.email).toBe("early@example.com");
    await React.act(async () => {
      container.querySelector("#reset").click(); // a commit writes "" back, no input event
    });
    expect(seen.email).toBe("");
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(container, { now: t0 + 50, capturedOnly: true });
    });
    expect(count).toBe(1);
    expect(seen.email).toBe("early@example.com");
    React.act(() => root.unmount());
  });

  it("a trusted keystroke after hydration drops the capture; her new text wins", async () => {
    const { container, root } = await hydrateAfterTyping({ email: "early@example.com" });
    const el = container.querySelector("#email");
    const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    await React.act(async () => {
      setNative.call(el, "");
      el.dispatchEvent(new Event("input", { bubbles: true })); // React heard it: state ""
    });
    // jsdom cannot dispatch a trusted event, so call the listener with one.
    onEarlyInput({ target: el, isTrusted: true });
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(container);
    });
    expect(count).toBe(0);
    expect(seen.email).toBe("");
    React.act(() => root.unmount());
  });

  it("a submit that makes React hydrate inside its own dispatch still sends the typed text", async () => {
    // WebKit, spec 17 (17/12): Enter on a field React does not own yet. The
    // document's capture listener runs first, sees the field unowned and keeps
    // the capture; React then hydrates synchronously inside the same submit,
    // the commit writes the rendered "" over the text, and the form's handler
    // read "" (no ?q=). The handler must restore before it reads.
    let submitted = null;
    function SearchForm() {
      const [q, setQ] = React.useState("");
      const ref = React.useRef(null);
      return h(
        "form",
        {
          onSubmit: (event) => {
            event.preventDefault();
            restoreTypedBeforeSubmit(event.currentTarget);
            submitted = ref.current.value;
          },
        },
        h("input", { id: "q", ref, type: "search", value: q, onChange: (event) => setQ(event.target.value) }),
      );
    }
    const container = document.createElement("div");
    container.innerHTML = renderToString(h(SearchForm));
    document.body.append(container);
    stopPrehydrationCapture();
    startPrehydrationCapture();
    const el = container.querySelector("#q");
    el.value = "לחם";
    el.dispatchEvent(new Event("input", { bubbles: true })); // unowned: captured
    const form = container.querySelector("form");
    // The submit reaches the document's capture listener while the field is
    // still unowned (the capture is kept), and only then does React own it:
    // the order inside one dispatch, written out.
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    let root;
    await React.act(async () => {
      root = hydrateRoot(container, h(SearchForm));
    });
    const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    setNative.call(el, ""); // the hydration commit wrote the rendered "" over it
    // React's own dispatch reaches the handler without a second native pass
    // through the document listener: call the handler it rendered.
    const props = form[Object.keys(form).find((k) => k.startsWith("__reactProps$"))];
    await React.act(async () => {
      props.onSubmit({ preventDefault() {}, currentTarget: form });
    });
    expect(submitted).toBe("לחם");
    React.act(() => root.unmount());
    container.remove();
  });

  it("a submit restores a wiped field before the form's own handler reads it, then lets go", async () => {
    let submitted = null;
    function SearchForm() {
      const [q, setQ] = React.useState("");
      const ref = React.useRef(null);
      React.useEffect(() => report({ q }));
      return h(
        "form",
        {
          onSubmit: (event) => {
            event.preventDefault();
            submitted = ref.current.value; // what ProducersClient reads (MEH-3153)
          },
        },
        h("input", { id: "q", ref, type: "search", value: q, onChange: (event) => setQ(event.target.value) }),
        h("button", { id: "clear", "aria-label": "clear", type: "button", onClick: () => setQ("") }),
      );
    }
    const container = document.createElement("div");
    container.innerHTML = renderToString(h(SearchForm));
    document.body.append(container);
    stopPrehydrationCapture();
    startPrehydrationCapture();
    const el = container.querySelector("#q");
    el.value = "לחם";
    el.dispatchEvent(new Event("input", { bubbles: true }));
    let root;
    await React.act(async () => {
      root = hydrateRoot(container, h(SearchForm));
    });
    const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    await React.act(async () => {
      setNative.call(el, ""); // the commit that empties it, before any pass ran
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await React.act(async () => {
      container.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(submitted).toBe("לחם");
    expect(seen.q).toBe("לחם");
    await React.act(async () => {
      container.querySelector("#clear").click(); // the form clears itself after sending
    });
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(container);
    });
    expect(count).toBe(0);
    expect(seen.q).toBe("");
    React.act(() => root.unmount());
    container.remove();
  });

  it("lets the form own the field once the capture has settled", async () => {
    const { container, root } = await hydrateAfterTyping({ email: "early@example.com" });
    const t0 = 2_000_000;
    await React.act(async () => {
      replayPrehydrationInput(container, { now: t0 });
    });
    await React.act(async () => {
      replayPrehydrationInput(container, { now: t0 + 50 }); // state matches: settle clock starts
    });
    await React.act(async () => {
      replayPrehydrationInput(container, { now: t0 + 50 + SETTLE_MS }); // settled: consumed
    });
    await React.act(async () => {
      container.querySelector("#reset").click(); // the form clears itself after sending
    });
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(container, { now: t0 + 5000 });
    });
    expect(count).toBe(0);
    expect(seen.email).toBe("");
    React.act(() => root.unmount());
  });

  // MEH-4710: a hydration error makes React throw the server HTML away and
  // render the tree again on the client. The field she typed into is removed
  // and an empty one with the same id takes its place; spec 17 then pressed
  // Enter on «» and the URL never got ?q= (WebKit core, PR #6748).
  // The client render React does after a failed hydration: a new root.
  function mountFresh(el) {
    const root = createRoot(el);
    root.render(h(Form));
    return root;
  }

  async function typeThenRenderAgain(typed, { claimedBeforeTheError = false } = {}) {
    const server = document.createElement("div");
    server.innerHTML = renderToString(h(Form));
    document.body.append(server);
    stopPrehydrationCapture();
    window[PREHYDRATION_CAPTURE_KEY].ids?.clear(); // each test is a page load
    startPrehydrationCapture();
    const field = server.querySelector("#email");
    field.value = typed;
    field.dispatchEvent(new Event("input", { bubbles: true }));
    // A mismatch AFTER the field in the tree: React already set its props on
    // the server node while hydrating it, then threw the boundary away.
    if (claimedBeforeTheError) field["__reactProps$claimed"] = { value: "", onChange: () => {} };
    server.remove(); // recovery: the server nodes are dropped, never committed
    const fresh = document.createElement("div");
    document.body.append(fresh);
    let next;
    await React.act(async () => {
      next = mountFresh(fresh);
    });
    return { fresh, next, field };
  }

  const enterAt = Date.UTC(2026, 7, 2, 12);
  function freezeEnterClock(onTestFinished) {
    // The replay expiry checks Date.now(); keep React's async scheduler real.
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => vi.useRealTimers());
    vi.setSystemTime(enterAt);
  }

  // MEH-4710: what the <head> script records for an Enter on a field React
  // does not own yet (jsdom cannot dispatch a trusted keydown).
  function enterPressedOn(field) {
    window[PREHYDRATION_CAPTURE_KEY].enter = { el: field, id: field.id, at: Date.now() };
  }

  function recordSubmits() {
    const submitted = [];
    const onSubmit = (event) => {
      event.preventDefault(); // jsdom has no navigation
      submitted.push(event.target.querySelector("#email").value);
    };
    document.addEventListener("submit", onSubmit);
    return { submitted, done: () => document.removeEventListener("submit", onSubmit) };
  }

  it("submits, once and with her text, the form that replaced the one her Enter was meant for (MEH-4710)", async ({ onTestFinished }) => {
    freezeEnterClock(onTestFinished);
    const { fresh, next, field } = await typeThenRenderAgain("early@example.com");
    enterPressedOn(field);
    const { submitted, done } = recordSubmits();
    await React.act(async () => {
      replayPrehydrationInput(document, { capturedOnly: true });
      vi.setSystemTime(enterAt + 50);
      replayPrehydrationInput(document, { capturedOnly: true }); // the next 50 ms pass
    });
    done();
    expect(submitted).toEqual(["early@example.com"]);
    React.act(() => next.unmount());
    fresh.remove();
  });

  it("does not submit a lost Enter once she types again in the new field (MEH-4710)", async ({ onTestFinished }) => {
    freezeEnterClock(onTestFinished);
    const { fresh, next, field } = await typeThenRenderAgain("early@example.com");
    enterPressedOn(field);
    const { submitted, done } = recordSubmits();
    const replacement = fresh.querySelector("#email");
    onEarlyInput({ target: replacement, isTrusted: true }); // a new keystroke: a new search
    await React.act(async () => {
      replayPrehydrationInput(document, { capturedOnly: true });
    });
    done();
    expect(submitted).toEqual([]);
    React.act(() => next.unmount());
    fresh.remove();
  });

  it("does not submit for an Enter whose form is still in the page (MEH-4710)", async ({ onTestFinished }) => {
    freezeEnterClock(onTestFinished);
    const { container, root } = await hydrateAfterTyping({ email: "early@example.com" });
    enterPressedOn(container.querySelector("#email"));
    const { submitted, done } = recordSubmits();
    await React.act(async () => {
      replayPrehydrationInput(document, { capturedOnly: true });
    });
    done();
    expect(submitted).toEqual([]); // the browser submits it itself, or she cancelled
    delete window[PREHYDRATION_CAPTURE_KEY].enter;
    React.act(() => root.unmount());
    container.remove();
  });

  it("carries the capture to the field rendered in place of the one she typed into (MEH-4710)", async () => {
    const { fresh, next } = await typeThenRenderAgain("early@example.com");
    expect(fresh.querySelector("#email").value).toBe(""); // the text is gone from the page
    await React.act(async () => {
      replayPrehydrationInput(fresh, { capturedOnly: true }); // the fast pass
    });
    expect(fresh.querySelector("#email").value).toBe("early@example.com");
    expect(seen.email).toBe("early@example.com");
    React.act(() => next.unmount());
    fresh.remove();
  });

  it("carries the capture when the hydration error came after the field (MEH-4710)", async () => {
    const { fresh, next } = await typeThenRenderAgain("early@example.com", { claimedBeforeTheError: true });
    await React.act(async () => {
      replayPrehydrationInput(fresh, { capturedOnly: true });
    });
    expect(seen.email).toBe("early@example.com");
    React.act(() => next.unmount());
    fresh.remove();
  });

  it("does not carry the capture over text she typed into the new field (MEH-4710)", async () => {
    const { fresh, next } = await typeThenRenderAgain("early@example.com");
    const field = fresh.querySelector("#email");
    await React.act(async () => {
      field.value = "new@example.com";
      field.dispatchEvent(new Event("input", { bubbles: true })); // React hears it
      onEarlyInput({ target: field, isTrusted: true }); // jsdom cannot dispatch a trusted event
    });
    await React.act(async () => {
      replayPrehydrationInput(fresh);
    });
    expect(seen.email).toBe("new@example.com");
    expect(field.value).toBe("new@example.com");
    React.act(() => next.unmount());
    fresh.remove();
  });

  it("does not carry text from a field React owned and then removed (MEH-4710)", async () => {
    // She typed, the page hydrated, then she left by a client navigation
    // before the capture settled: the next page's field with the same id
    // starts empty.
    const { container, root } = await hydrateAfterTyping({ email: "early@example.com" });
    await React.act(async () => {
      replayPrehydrationInput(container, { capturedOnly: true }); // the fast pass runs every 50 ms
    });
    React.act(() => root.unmount());
    container.remove();
    const fresh = document.createElement("div");
    document.body.append(fresh);
    let next;
    await React.act(async () => {
      next = mountFresh(fresh);
    });
    let count;
    await React.act(async () => {
      count = replayPrehydrationInput(fresh, { capturedOnly: true });
    });
    expect(count).toBe(0);
    expect(fresh.querySelector("#email").value).toBe("");
    expect(seen.email).toBe("");
    React.act(() => next.unmount());
    fresh.remove();
  });
});

describe("prehydration <head> capture script (MEH-3164)", () => {
  it("records input on a field React does not own, into the map the module shares", () => {
    const key = PREHYDRATION_CAPTURE_KEY;
    expect(PREHYDRATION_CAPTURE_SCRIPT).toContain(JSON.stringify(key));
    // The module adopted (or created) the shared map at import.
    expect(window[key]).toBeInstanceOf(WeakMap);
    const saved = window[key];
    delete window[key];
    const fresh = new Function(PREHYDRATION_CAPTURE_SCRIPT);
    fresh();
    const map = window[key];
    expect(map).toBeInstanceOf(WeakMap);
    expect(map).not.toBe(saved);
    const input = document.createElement("input");
    document.body.append(input);
    input.value = "לחם";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(map.get(input)).toBe("לחם");
    // MEH-4710: no id, no entry; a field with an id is recorded by it, so the
    // module can follow it when a failed hydration replaces it.
    expect(map.ids).toBeUndefined();
    const named = document.createElement("input");
    named.id = "producers-search-input";
    document.body.append(named);
    named.value = "לחם";
    named.dispatchEvent(new Event("input", { bubbles: true }));
    expect(map.ids.get("producers-search-input")).toBe(named);
    named.remove();
    // Untrusted event on an owned field (React's clone) keeps the capture.
    input["__reactProps$test"] = { value: "" };
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    expect(map.get(input)).toBe("לחם");
    input.remove();
    window[key] = saved;
  });

  // Runs the script on a fresh map and hands back its listeners by event type,
  // so a test can feed them events jsdom cannot make (trusted ones).
  function installHeadScript() {
    const real = document.addEventListener;
    const listeners = {};
    document.addEventListener = (type, fn) => {
      listeners[type] = fn;
    };
    try {
      new Function(PREHYDRATION_CAPTURE_SCRIPT)();
    } finally {
      document.addEventListener = real;
    }
    return listeners;
  }

  it("drops a capture on a trusted keystroke into a field React owns", () => {
    const key = PREHYDRATION_CAPTURE_KEY;
    const saved = window[key];
    delete window[key];
    const { input: listener } = installHeadScript();
    const map = window[key];
    const input = document.createElement("input");
    input.value = "לחם";
    listener({ target: input, isTrusted: true });
    expect(map.get(input)).toBe("לחם");
    input["__reactProps$test"] = { value: "" };
    listener({ target: input, isTrusted: false });
    expect(map.get(input)).toBe("לחם");
    listener({ target: input, isTrusted: true });
    expect(map.has(input)).toBe(false);
    window[key] = saved;
  });

  // MEH-4710: an Enter React may answer by throwing the form away.
  it("records a trusted Enter on a field React does not own, and any submit drops it", () => {
    const key = PREHYDRATION_CAPTURE_KEY;
    const saved = window[key];
    delete window[key];
    const { keydown, submit } = installHeadScript();
    const map = window[key];
    const form = document.createElement("form");
    const input = document.createElement("input");
    input.id = "producers-search-input";
    form.append(input);
    const enter = (over = {}) => keydown({ target: input, key: "Enter", isTrusted: true, isComposing: false, ...over });
    enter({ isTrusted: false }); // a script's Enter submits nothing
    enter({ isComposing: true }); // confirms a word in the keyboard, not a search
    enter({ keyCode: 229 }); // the same, on a Safari that leaves isComposing false
    enter({ key: "a" });
    expect(map.enter).toBeUndefined();
    enter();
    expect(map.enter).toMatchObject({ el: input, id: "producers-search-input" });
    submit({ target: form });
    expect(map.enter).toBeUndefined();
    input["__reactProps$test"] = { value: "" }; // React owns it: its own onSubmit answers
    enter();
    expect(map.enter).toBeUndefined();
    window[key] = saved;
  });

  it("the module adopts what the head script captured before it loaded", async () => {
    const key = PREHYDRATION_CAPTURE_KEY;
    const saved = window[key];
    delete window[key];
    new Function(PREHYDRATION_CAPTURE_SCRIPT)();
    const h = React19.createElement;
    function Box() {
      const [v, setV] = React19.useState("");
      return h("input", { id: "box", type: "text", value: v, onChange: (event) => setV(event.target.value) });
    }
    const container = document.createElement("div");
    container.innerHTML = render19(h(Box));
    document.body.append(container);
    const el = container.querySelector("#box");
    el.value = "לחם";
    el.dispatchEvent(new Event("input", { bubbles: true })); // only the head script hears this
    el.value = ""; // hydration's write, before the module chunk evaluates
    vi.resetModules();
    const fresh = await import("@/lib/replay-prehydration-input");
    let root;
    await React19.act(async () => {
      root = hydrate19(container, h(Box));
    });
    let count;
    await React19.act(async () => {
      count = fresh.replayPrehydrationInput(container);
    });
    expect(count).toBe(1);
    expect(el.value).toBe("לחם");
    fresh.stopPrehydrationCapture();
    React19.act(() => root.unmount());
    container.remove();
    window[key] = saved;
  });

  // MEH-3164 (19/11): the shape measured on WebKit. ONE trusted keystroke:
  // the head script hears it while the field is unowned, React then hydrates
  // the field synchronously inside the same dispatch (owned, emptied), and
  // the module's listener behind React's hears the very same event. It must
  // not read it as "she typed after hydration".
  it("keeps the capture when React hydrates the field inside the keystroke's own dispatch", () => {
    expect(PREHYDRATION_CAPTURE_SCRIPT).toContain(PREHYDRATION_EVENT_MARK);
    const key = PREHYDRATION_CAPTURE_KEY;
    const saved = window[key];
    delete window[key];
    const { input: headListener } = installHeadScript();
    const map = window[key];
    const input = document.createElement("input");
    input.value = "לחם";
    const keystroke = { target: input, isTrusted: true };
    headListener(keystroke); // field not owned yet: captured, event marked
    expect(keystroke[PREHYDRATION_EVENT_MARK]).toBe(1);
    input["__reactProps$test"] = { value: "" }; // sync hydration in the same dispatch
    input.value = "";
    headListener(keystroke); // the same event again: the mark keeps the capture
    expect(map.get(input)).toBe("לחם");
    headListener({ target: input, isTrusted: true }); // control: a new keystroke wins
    expect(map.has(input)).toBe(false);
    window[key] = saved;
  });

  // MEH-3080: the window between "React attached its props to the node" and
  // "React committed the tree". A keystroke there reaches no state: React
  // restores the rendered "" over it, and the owned-field rule (above) had
  // already dropped the capture, so nothing could put the text back. Measured
  // on WebKit under load: the home hero search lost "חלב" in 12 of 12 loads.
  describe("a keystroke in the props-attached, not-yet-committed window (MEH-3080)", () => {
    const owned = (input, value) => {
      input["__reactProps$test"] = { value, onChange: () => {} };
    };
    const mount = () => {
      const input = document.createElement("input");
      input.type = "text";
      document.body.append(input);
      return input;
    };

    it("module: keeps the text when React restored the rendered value over it", () => {
      vi.useFakeTimers();
      try {
        const input = mount();
        owned(input, "");
        input.value = "לחם";
        onEarlyInput({ target: input, isTrusted: true });
        expect(window[PREHYDRATION_CAPTURE_KEY].has(input)).toBe(false); // sync: dropped, as before
        input.value = ""; // React's controlled-input restore, end of the dispatch
        vi.runAllTimers();
        expect(window[PREHYDRATION_CAPTURE_KEY].get(input)).toBe("לחם");
        input.remove();
      } finally {
        vi.useRealTimers();
      }
    });

    it("module: control, React took the keystroke, so nothing is captured", () => {
      vi.useFakeTimers();
      try {
        const input = mount();
        owned(input, "");
        input.value = "לחם";
        onEarlyInput({ target: input, isTrusted: true });
        owned(input, "לחם"); // React re-rendered with the new state; the DOM keeps the text
        vi.runAllTimers();
        expect(window[PREHYDRATION_CAPTURE_KEY].has(input)).toBe(false);
        input.remove();
      } finally {
        vi.useRealTimers();
      }
    });

    it("module: control, a later keystroke supersedes the check", () => {
      vi.useFakeTimers();
      try {
        const input = mount();
        owned(input, "");
        input.value = "ל";
        onEarlyInput({ target: input, isTrusted: true });
        input.value = "לח";
        owned(input, "לח");
        onEarlyInput({ target: input, isTrusted: true });
        vi.runAllTimers();
        expect(window[PREHYDRATION_CAPTURE_KEY].has(input)).toBe(false);
        input.remove();
      } finally {
        vi.useRealTimers();
      }
    });

    it("head script: keeps the text when React restored the rendered value over it", () => {
      vi.useFakeTimers();
      const key = PREHYDRATION_CAPTURE_KEY;
      const saved = window[key];
      delete window[key];
      try {
        const { input: listener } = installHeadScript();
        const map = window[key];
        const input = mount();
        owned(input, "");
        input.value = "לחם";
        listener({ target: input, isTrusted: true });
        expect(map.has(input)).toBe(false);
        input.value = "";
        vi.runAllTimers();
        expect(map.get(input)).toBe("לחם");
        input.remove();
      } finally {
        window[key] = saved;
        vi.useRealTimers();
      }
    });

    it("module: a post-hydration onChange that rejects a character is not re-captured", () => {
      vi.useFakeTimers();
      try {
        const input = mount();
        input.value = "ab";
        owned(input, "ab"); // state already moved off the server-rendered ""
        input.value = "abx";
        onEarlyInput({ target: input, isTrusted: true });
        input.value = "ab"; // the numeric filter / maxLength rejected "x"
        vi.runAllTimers();
        expect(window[PREHYDRATION_CAPTURE_KEY].has(input)).toBe(false);
        input.remove();
      } finally {
        vi.useRealTimers();
      }
    });

    it("module: a field detached by a hydration-error replacement is not captured", () => {
      vi.useFakeTimers();
      try {
        const input = mount();
        owned(input, "");
        input.value = "לחם";
        onEarlyInput({ target: input, isTrusted: true });
        input.value = "";
        input.remove();
        vi.runAllTimers();
        expect(window[PREHYDRATION_CAPTURE_KEY].has(input)).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("module: text kept after the window reaches the field a hydration error then renders in its place (MEH-3080 + MEH-4710)", () => {
      vi.useFakeTimers();
      try {
        const input = mount();
        input.id = "combined-search";
        owned(input, "");
        input.value = "לחם";
        onEarlyInput({ target: input, isTrusted: true });
        input.value = ""; // React restored the rendered value over the keystroke
        vi.runAllTimers();
        expect(window[PREHYDRATION_CAPTURE_KEY].get(input)).toBe("לחם");
        // The failed hydration throws the server field away; the client render
        // puts an empty field with the same id in its place.
        input.remove();
        const onChange = vi.fn();
        const next = document.createElement("input");
        next.type = "text";
        next.id = "combined-search";
        document.body.append(next);
        next["__reactProps$test"] = { value: "", onChange };
        next.addEventListener("input", onChange); // stands in for React's onChange dispatch
        replayPrehydrationInput(document, { capturedOnly: true });
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(next.value).toBe("לחם");
        next.remove();
        window[PREHYDRATION_CAPTURE_KEY].ids?.clear();
      } finally {
        vi.useRealTimers();
      }
    });

    it("module: a keystroke marker is cleared once its timer has run", () => {
      vi.useFakeTimers();
      try {
        const input = mount();
        owned(input, "");
        input.value = "לחם";
        onEarlyInput({ target: input, isTrusted: true });
        vi.runAllTimers();
        expect(input.__mehLastKeystroke).toBeNull();
        input.remove();
      } finally {
        vi.useRealTimers();
      }
    });

    describe("head script", () => {
      /** Runs the real inline script with a capturable listener; `run` gets it. */
      const withHeadScript = (run) => {
        vi.useFakeTimers();
        const key = PREHYDRATION_CAPTURE_KEY;
        const saved = window[key];
        delete window[key];
        try {
          run(installHeadScript().input, window[key]);
        } finally {
          window[key] = saved;
          vi.useRealTimers();
        }
      };

      it("control: React took the keystroke, so nothing is captured", () => {
        withHeadScript((listener, map) => {
          const input = mount();
          owned(input, "");
          input.value = "לחם";
          listener({ target: input, isTrusted: true });
          owned(input, "לחם");
          vi.runAllTimers();
          expect(map.has(input)).toBe(false);
          input.remove();
        });
      });

      it("control: a later keystroke supersedes the check", () => {
        withHeadScript((listener, map) => {
          const input = mount();
          owned(input, "");
          input.value = "ל";
          listener({ target: input, isTrusted: true });
          input.value = "לח";
          owned(input, "לח");
          listener({ target: input, isTrusted: true });
          vi.runAllTimers();
          expect(map.has(input)).toBe(false);
          input.remove();
        });
      });

      it("a field detached by a hydration-error replacement is not captured", () => {
        withHeadScript((listener, map) => {
          const input = mount();
          owned(input, "");
          input.value = "לחם";
          listener({ target: input, isTrusted: true });
          input.value = "";
          input.remove();
          vi.runAllTimers();
          expect(map.has(input)).toBe(false);
        });
      });

      it("a post-hydration onChange that rejects a character is not re-captured", () => {
        withHeadScript((listener, map) => {
          const input = mount();
          input.value = "ab";
          owned(input, "ab");
          input.value = "abx";
          listener({ target: input, isTrusted: true });
          input.value = "ab";
          vi.runAllTimers();
          expect(map.has(input)).toBe(false);
          input.remove();
        });
      });

      it("a re-capture after the window also records the id, so a replacement field can inherit it (MEH-4710)", () => {
        withHeadScript((listener, map) => {
          const input = mount();
          input.id = "head-combined";
          owned(input, "");
          input.value = "לחם";
          listener({ target: input, isTrusted: true });
          input.value = "";
          vi.runAllTimers();
          expect(map.get(input)).toBe("לחם");
          expect(map.ids.get("head-combined")).toBe(input);
          input.remove();
        });
      });

      it("a keystroke marker is cleared once its timer has run", () => {
        withHeadScript((listener) => {
          const input = mount();
          owned(input, "");
          input.value = "לחם";
          listener({ target: input, isTrusted: true });
          vi.runAllTimers();
          expect(input.__mehLastKeystroke).toBeNull();
          input.remove();
        });
      });

      it("a number field is left alone, as in the module", () => {
        withHeadScript((listener, map) => {
          const input = mount();
          input.type = "number";
          owned(input, "");
          input.value = "5";
          listener({ target: input, isTrusted: true });
          input.value = "";
          vi.runAllTimers();
          expect(map.has(input)).toBe(false);
          input.remove();
        });
      });
    });
  });

  it("the module drops a capture only for an unmarked trusted event on an owned field", () => {
    const input = document.createElement("input");
    input.type = "text";
    document.body.append(input);
    input.value = "לחם";
    const first = { target: input, isTrusted: true };
    onEarlyInput(first); // unowned: remembered, and the event is marked
    expect(first[PREHYDRATION_EVENT_MARK]).toBe(1);
    input["__reactProps$test"] = { value: "", onChange: () => {} };
    input.value = "";
    onEarlyInput(first); // same event after sync hydration: capture kept
    expect(window[PREHYDRATION_CAPTURE_KEY].get(input)).toBe("לחם");
    onEarlyInput({ target: input, isTrusted: true }); // a new keystroke after hydration
    expect(window[PREHYDRATION_CAPTURE_KEY].has(input)).toBe(false);
    input.remove();
  });
});

// MEH-3080: ProducersClient keeps its in-page search while it holds text typed
// before hydration; this is the read it makes on its first render.
describe("typedBeforeHydration (MEH-3080)", () => {
  it("returns the text typed into a field by its id, and nothing once she types after hydration", () => {
    const field = document.createElement("input");
    field.id = "typed-before-hydration-field";
    document.body.append(field);
    expect(typedBeforeHydration(field.id)).toBe("");
    field.value = "לחם";
    onEarlyInput({ target: field, isTrusted: true }); // React does not own it yet
    expect(typedBeforeHydration(field.id)).toBe("לחם");
    expect(typedBeforeHydration("no-such-field")).toBe("");
    field["__reactProps$test"] = { value: "לחם" };
    onEarlyInput({ target: field, isTrusted: true }); // a keystroke after hydration
    expect(typedBeforeHydration(field.id)).toBe("");
    field.remove();
  });
});
