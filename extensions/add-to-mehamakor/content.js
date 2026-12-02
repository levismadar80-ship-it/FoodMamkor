// הוסף למהמקור — the button (MEH-4049).
//
// Shows «הוסף למהמקור» on an Instagram profile or a Google Maps place, and on
// click reads THAT page (reader.js) and opens the admin «בית עסק חדש» form in a
// new tab with the details in the URL #fragment. The page's latest photos are
// fetched by background.js and wait there for the form (admin-bridge.js).
// Only on a click, only this page: nothing crawls, nothing goes to a server.
(function () {
  "use strict";
  const R = globalThis.MehamakorReader;
  if (!R) return;

  const ID = "mehamakor-add-button";

  function button() {
    const b = document.createElement("button");
    b.id = ID;
    b.type = "button";
    b.textContent = "הוסף למהמקור";
    b.setAttribute("dir", "rtl");
    Object.assign(b.style, {
      position: "fixed",
      insetBlockEnd: "20px",
      insetInlineStart: "20px",
      zIndex: "2147483647",
      background: "#2e6853",
      color: "#fff",
      border: "none",
      borderRadius: "999px",
      padding: "10px 18px",
      font: "600 15px system-ui, sans-serif",
      boxShadow: "0 2px 8px rgba(0,0,0,.25)",
      cursor: "pointer",
    });
    b.addEventListener("click", onClick);
    return b;
  }

  // Instagram hides all but the first bio link behind «… and N more»; the
  // full list (the WhatsApp group too) is in a «Links» dialog. Open it, let
  // the reader see it, close it. Best-effort: no dialog → read without it.
  const LINKS_BUTTON_RE = /\s(and|ועוד)\s+\d+(\s+more)?\s*$/i;
  const linksDialog = () =>
    [...document.querySelectorAll('div[role="dialog"]')].find((d) =>
      /^(links|קישורים)$/i.test((d.querySelector("h1, h2, [role='heading']")?.textContent || "").trim()),
    );
  async function openLinksDialog() {
    if (R.pageKind(location.href) !== "instagram" || linksDialog()) return null;
    const btn = [...document.querySelectorAll('header [role="button"], header button')].find((b) =>
      LINKS_BUTTON_RE.test((b.textContent || "").replace(/\s+/g, " ")),
    );
    if (!btn) return null;
    btn.click();
    // Wait for the dialog and its links (the heading can render first).
    for (let i = 0; i < 15 && !linksDialog()?.querySelector("a[href]"); i++) await new Promise((r) => setTimeout(r, 100));
    // In a UI language whose title is not «Links» / «קישורים» the dialog is
    // open but not recognised: return a marker so it is still closed.
    return linksDialog() || "unrecognised";
  }
  function closeDialog(dlg) {
    if (!dlg) return;
    if (dlg !== "unrecognised" && !dlg.isConnected) return;
    const close = dlg === "unrecognised" ? null : dlg.querySelector('[aria-label="Close"], [aria-label="סגירה"], [aria-label="סגור"]');
    const target = close && (close.closest("button, [role='button']") || close);
    if (target) target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    else document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  }

  async function onClick() {
    // The links dialog first (≤1.5 s, while this tab is still in front and its
    // timers run), then the new tab: a popup blocker allows window.open for
    // 5 s after a click (Chrome's transient user activation).
    const dlg = await openLinksDialog();
    const payload = R.readPage(document, location.href);
    closeDialog(dlg);
    if (!payload) return;
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    const target = await new Promise((done) => {
      try {
        chrome.storage.sync.get({ target: "production" }, (v) => done(v.target));
      } catch {
        done("production");
      }
    });
    if (payload.photo_srcs?.length || payload.logo_src) {
      this.textContent = "אוסף תמונות…";
      try {
        const key = await chrome.runtime.sendMessage({ type: "stash-photos", srcs: payload.photo_srcs || [], logo: payload.logo_src || "" });
        if (key) payload.photos_key = key;
      } catch {
        /* the form opens without photos */
      }
      this.textContent = "הוסף למהמקור";
    }
    const url = R.draftUrl(target, payload);
    if (tab) tab.location.href = url;
    else window.open(url, "_blank");
  }

  // Instagram and Maps are single-page apps: the URL changes without a page
  // load, so the button follows the URL instead of the load event.
  let last = "";
  function sync() {
    if (location.href === last) return;
    last = location.href;
    const existing = document.getElementById(ID);
    const wanted = Boolean(R.pageKind(location.href));
    if (wanted && !existing) document.body.appendChild(button());
    if (!wanted && existing) existing.remove();
  }

  sync();
  setInterval(sync, 1000);
})();
