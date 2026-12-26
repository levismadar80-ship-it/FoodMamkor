// הוסף למהמקור — photo fetcher (MEH-4049).
//
// The content script on Instagram / Maps cannot fetch CDN images across
// origins; this service worker can (host_permissions). It downloads the
// grid photos the reader found, shrinks each to a JPEG of at most 1600 px,
// and keeps them in chrome.storage.local under a one-time key. The admin
// page asks for that key through admin-bridge.js, which hands the photos
// over and deletes them. Nothing is sent to any server from here.
"use strict";

const MAX_PHOTOS = 9;
const MAX_SIDE = 1600;
const TTL_MS = 60 * 60 * 1000;
// Only the CDNs the readers take photos from (the same as host_permissions).
const PHOTO_HOST = /(^|\.)(cdninstagram\.com|fbcdn\.net|googleusercontent\.com)$/;
const isPhotoUrl = (s) => {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && PHOTO_HOST.test(u.hostname);
  } catch {
    return false;
  }
};

function base64(buffer) {
  const bytes = new Uint8Array(buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function toJpegDataUrl(src) {
  const res = await fetch(src, { credentials: "omit" });
  if (!res.ok) throw new Error(String(res.status));
  const bitmap = await createImageBitmap(await res.blob());
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.88 });
  return "data:image/jpeg;base64," + base64(await jpeg.arrayBuffer());
}

async function dropExpired() {
  const all = await chrome.storage.local.get(null);
  const old = Object.keys(all).filter((k) => k.startsWith("photos:") && Date.now() - (all[k]?.at || 0) > TTL_MS);
  if (old.length) await chrome.storage.local.remove(old);
}

async function stash(srcs, logoSrc) {
  await dropExpired();
  const photos = [];
  for (const src of srcs.slice(0, MAX_PHOTOS)) {
    try {
      photos.push(await toJpegDataUrl(src));
    } catch {
      // A photo that does not load is skipped; the post link is still in the note.
    }
  }
  // MEH-3611: the profile picture, offered to the form as the logo.
  let logo = "";
  if (logoSrc) {
    try {
      logo = await toJpegDataUrl(logoSrc);
    } catch {
      // No logo; the admin uploads one herself.
    }
  }
  if (!photos.length && !logo) return "";
  const key = crypto.randomUUID().replace(/-/g, "");
  try {
    await chrome.storage.local.set({ ["photos:" + key]: { at: Date.now(), photos, logo } });
  } catch {
    return "";
  }
  return key;
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== "stash-photos" || !Array.isArray(msg.srcs)) return false;
  const logo = typeof msg.logo === "string" && isPhotoUrl(msg.logo) ? msg.logo : "";
  stash(msg.srcs.filter((s) => typeof s === "string" && isPhotoUrl(s)), logo).then(reply, () => reply(""));
  return true; // reply is async
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== "take-photos" || typeof msg.key !== "string") return false;
  const k = "photos:" + msg.key;
  chrome.storage.local.get(k).then(async (got) => {
    await chrome.storage.local.remove(k);
    reply({ photos: got[k]?.photos || [], logo: got[k]?.logo || "" });
  }, () => reply([]));
  return true;
});

// MEH-4141: the drafts the admin opened lately (the last 6 per site), so the button can offer «add
// to this draft». A draft's edit page announces itself through
// admin-bridge.js; only the id, name, Instagram handle and site are kept.
const MAX_DRAFTS = 6;
// The same pattern as DRAFT_ID_RE in reader.js (a worker cannot load that
// content script); change one, change the other.
const DRAFT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SITES = ["https://mehamakor.co.il", "https://staging.mehamakor.co.il"];
// MEH-4467: the admin's own address is the same site as the main one, so its
// drafts are kept together. The main address sends /admin there, #import kept.
const ADMIN_SITE = "https://admin.mehamakor.co.il";

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== "remember-draft" || !DRAFT_ID_RE.test(String(msg.id))) return false;
  const from = sender.origin || (sender.url ? new URL(sender.url).origin : "");
  const origin = from === ADMIN_SITE ? SITES[0] : from;
  if (!SITES.includes(origin)) return false;
  const entry = {
    id: String(msg.id),
    name: String(msg.name || "").slice(0, 80),
    instagram: String(msg.instagram || "").slice(0, 100),
    live: msg.live === true, // MEH-3611: past draft, no logo: the logo only
    origin,
    at: Date.now(),
  };
  chrome.storage.local.get({ drafts: [] }).then(async ({ drafts }) => {
    const rest = (Array.isArray(drafts) ? drafts : []).filter((d) => !(d.id === entry.id && d.origin === origin));
    // The last MAX_DRAFTS per site: staging drafts never push out live ones.
    const here = [entry, ...rest.filter((d) => d.origin === origin)].slice(0, MAX_DRAFTS);
    await chrome.storage.local.set({ drafts: [...here, ...rest.filter((d) => d.origin !== origin)] });
    reply(true);
  }, () => reply(false));
  return true;
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== "list-drafts") return false;
  chrome.storage.local.get({ drafts: [] }).then(({ drafts }) => reply(Array.isArray(drafts) ? drafts : []), () => reply([]));
  return true;
});
