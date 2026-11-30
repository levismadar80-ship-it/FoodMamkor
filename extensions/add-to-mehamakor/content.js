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

  // The tab is opened inside the click (a popup blocker allows only that) and
  // pointed at the form once the photos are stashed.
  async function onClick() {
    const payload = R.readPage(document, location.href);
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
    if (payload.photo_srcs?.length) {
      this.textContent = "אוסף תמונות…";
      try {
        const key = await chrome.runtime.sendMessage({ type: "stash-photos", srcs: payload.photo_srcs });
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
