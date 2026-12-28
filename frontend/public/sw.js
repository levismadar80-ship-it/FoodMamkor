/**
 * Static service worker: Web Push (MEH-1326) and the offline page (MEH-4793).
 *
 * The only thing it caches is the two offline pages. A page load always goes
 * to the network; the cached page is shown only when the network fails, so a
 * stale page of the site can never be served. Every other request (API, images,
 * scripts) is left to the browser: the handler returns without respondWith.
 *
 * DO NOT cache site pages or API answers here (MEH-1326): prices, stock and
 * signed-in screens would go stale on the device.
 *
 * Served from /public with no bundler plugin (next-pwa died with the Turbopack
 * move, MEH-372). Registered for every visitor by
 * components/ServiceWorkerRegister.jsx, and by lib/push.js on a push opt-in.
 *
 * To switch the offline page off: delete the "fetch" listener below and deploy.
 * Keep the file and the registration: unregistering would end everyone's push.
 */

// Bump the number when an offline page changes: a new name re-fetches both.
const OFFLINE_CACHE = "offline-v2";
const OFFLINE_HE = "/offline.html";
const OFFLINE_EN = "/offline-en.html";

self.addEventListener("install", (event) => {
  // A fix here takes over at once, not after every tab closes. Safe: no page
  // depends on which version of this file is running.
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      .then((cache) => cache.addAll([OFFLINE_HE, OFFLINE_EN].map((url) => new Request(url, { cache: "reload" }))))
      // Push must still install when an offline page could not be fetched.
      .catch(() => {})
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith("offline-") && n !== OFFLINE_CACHE).map((n) => caches.delete(n)));
      // The page request starts while the worker boots, so it adds no wait.
      await self.registration.navigationPreload?.enable();
    })()
  );
});

async function pageOrOffline(event) {
  try {
    return (await event.preloadResponse) || (await fetch(event.request));
  } catch (error) {
    const { pathname } = new URL(event.request.url);
    const english = pathname === "/en" || pathname.startsWith("/en/");
    const page = await caches.match(english ? OFFLINE_EN : OFFLINE_HE);
    if (!page) throw error;
    return page;
  }
}

self.addEventListener("fetch", (event) => {
  if (event.request.mode === "navigate" && event.request.method === "GET") event.respondWith(pageOrOffline(event));
});

/**
 * The number on the installed app's icon (Badging API). Only a push that names
 * a count touches it: the favorite alerts come through here too. Never throws
 * and never rejects, so it cannot cost the notification.
 */
async function showCount(count) {
  if (!Number.isInteger(count) || count < 0) return;
  try {
    if (count > 0) await self.navigator.setAppBadge(count);
    else await self.navigator.clearAppBadge();
  } catch {
    // No badge in this browser, or it refused: the notification still says it.
  }
}

// MEH-4650: lib/order-push-sign-out.js leaves this mark at a sign-out and takes
// it off when the server confirms that the order alerts ended here.
const HOLD_CACHE = "order-push";
const HOLD_KEY = "/order-push-ended";
const ORDERS_PATH = "/producer/dashboard/orders";

/** An order alert on a browser its owner signed out of. Never rejects. */
async function signedOutOrder(url) {
  if (!String(url).includes(ORDERS_PATH)) return false;
  try {
    return Boolean(await caches.match(HOLD_KEY, { cacheName: HOLD_CACHE }));
  } catch {
    return false;
  }
}

/** Browsers require a visible notification for every push, so a held order
 * still shows one, without the buyer's name and without the count. */
async function notify({ title = "מהמקור", body = "", url = "/", app_badge: count }) {
  const held = await signedOutOrder(url);
  await Promise.all([
    self.registration.showNotification(title, {
      body: held ? "כדי לראות את ההזמנה צריך להתחבר לחשבון" : body,
      icon: "/icon-192.png",
      // MEH-2834: Android draws the badge from its alpha only — a one-colour
      // seed silhouette on transparent, not the full-colour icon (a white square).
      badge: "/badge-96.png",
      data: { url },
      dir: "rtl",
      lang: "he",
    }),
    held ? undefined : showCount(count),
  ]);
}

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    payload = { title: "מהמקור", body: event.data.text(), url: "/" };
  }

  event.waitUntil(notify(payload));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
