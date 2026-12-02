// הוסף למהמקור — hands the stashed photos to the admin «בית עסק חדש» page
// (MEH-4049). The page (frontend/lib/extension-import.js, askForPhotos) posts
// {type: "mehamakor-ext:want-photos", key} to its own window; this answers
// once with {type: "mehamakor-ext:photos", key, photos, logo} (logo: the
// profile picture, MEH-3611). The photos are
// deleted from the extension as they are handed over.
(function () {
  "use strict";
  const answers = new Map();
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (!d || d.type !== "mehamakor-ext:want-photos" || typeof d.key !== "string") return;
    // The page asks more than once (it may ask before this script loads, and
    // React can mount twice). The worker hands the photos over only once, so
    // the answer is kept here and every ask for the key gets the same one.
    if (!answers.has(d.key)) {
      answers.set(
        d.key,
        new Promise((done) => chrome.runtime.sendMessage({ type: "take-photos", key: d.key }, (p) => done(p || {}))),
      );
    }
    answers.get(d.key).then(({ photos = [], logo = "" }) => {
      window.postMessage({ type: "mehamakor-ext:photos", key: d.key, photos, logo }, location.origin);
    });
  });
  // Tells the page the bridge is here, so it can ask (the page may have
  // asked before this script loaded).
  window.postMessage({ type: "mehamakor-ext:ready" }, location.origin);
})();
