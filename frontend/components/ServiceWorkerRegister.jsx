// @ts-check
"use client";
/**
 * Module:   ServiceWorkerRegister
 * Purpose:  Registers public/sw.js for every visitor, so a page opened with no
 *           network shows our offline page instead of the browser's error.
 * Does NOT: ask for push permission; that is lib/push.js, on the same worker.
 * Related:  public/sw.js, public/offline.html, public/offline-en.html
 * History:  MEH-4793 (creation)
 */
import { useEffect } from "react";

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    // After load, so it never competes with the page's own first requests.
    const register = () => { navigator.serviceWorker.register("/sw.js").catch(() => { /* no worker: the site works without offline pages and push */ }); };
    if (document.readyState === "complete") {
      register();
      return;
    }
    window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);
  return null;
}
