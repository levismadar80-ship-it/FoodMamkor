// הוסף למהמקור — hands the stashed photos to the admin «בית עסק חדש» page
// (MEH-4049). The page (frontend/lib/extension-import.js, askForPhotos) posts
// {type: "mehamakor-ext:want-photos", key} to its own window; this answers
// once with {type: "mehamakor-ext:photos", key, photos}. The photos are
// deleted from the extension as they are handed over.
(function () {
  "use strict";
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.type !== "mehamakor-ext:want-photos" || typeof d.key !== "string") return;
    chrome.runtime.sendMessage({ type: "take-photos", key: d.key }, (photos) => {
      window.postMessage({ type: "mehamakor-ext:photos", key: d.key, photos: photos || [] }, location.origin);
    });
  });
  // Tells the page the bridge is here, so it can ask (the page may have
  // asked before this script loaded).
  window.postMessage({ type: "mehamakor-ext:ready" }, location.origin);
})();
