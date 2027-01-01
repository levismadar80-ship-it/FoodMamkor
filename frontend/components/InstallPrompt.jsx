// @ts-check
/// <reference path="../types/browser-globals.d.ts" />
"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { DeviceMobile, Export } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { trackEvent } from "@/lib/analytics";
import { COOKIE_CONSENT_EVENT, hasFullCookieConsent } from "@/lib/cookie-consent";
import { useHydrated } from "@/lib/use-client-store";
import { isIosWebKit } from "@/components/IosViewportPin";

const OPEN_KEY = "app_open_counted";
const isInstalledApp = () => window.matchMedia?.("(display-mode: standalone)")?.matches || navigator.standalone === true;

// iPadOS 13+ Safari asks for the desktop site and names itself «Macintosh», so
// the word «iPad» alone missed every iPad (Sapir 26/12). One check for the
// whole site: IosViewportPin's, which already reads the touch points.
const isAppleTouchDevice = () => isIosWebKit(navigator);

// Instagram, Facebook, TikTok and LINE open links in their own window, which has
// no «Add to Home Screen» and no install event. The row there says to open the
// site in the browser first, as most visitors arrive from Instagram (26/12).
function isInAppBrowser() {
  const ua = navigator.userAgent || "";
  // Case-sensitive: LINE writes «Line/», and «On-line/» in other agents must not match. Threads is «Barcelona».
  return /FBAN|FBAV|FB_IAB|Instagram|Barcelona|musical_ly|BytedanceWebview| Line\//.test(ua);
}

// MEH-4793: iOS fires no install event, so an open from the icon is the only
// sign there that someone added the site. Counted once per session, and only with
// consent: without it nothing is sent, so nothing is marked as counted either.
function countAppOpen() {
  if (!isInstalledApp() || !hasFullCookieConsent()) return;
  try {
    // eslint-disable-next-line no-restricted-syntax -- only counts an open; nothing on screen reads it
    if (sessionStorage.getItem(OPEN_KEY)) return;
    sessionStorage.setItem(OPEN_KEY, "1");
  } catch {
    // cannot read or write: this open is not counted
    return;
  }
  trackEvent("app_opened_from_icon");
}

const listeners = new Set();
let nativePrompt = null;
function publishPrompt(value) {
  nativePrompt = value;
  for (const listener of listeners) listener();
}
function subscribeToPrompt(listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// Sapir 23/12: the offer lives in the account menu (חשבון), as built on
// 14/12 in PR 6525 and lost when that PR closed unmerged. A card floating over
// every page covered the footer and the content above the bottom bar.
// The browser event may arrive before the account menu opens. Capture its
// capability, but never initiate installation without a click from the user.
export default function InstallPrompt() {
  useEffect(() => {
    const capture = (event) => {
      event.preventDefault();
      publishPrompt(event);
    };
    const installed = () => {
      publishPrompt(null);
      trackEvent("app_installed");
    };
    countAppOpen();
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", installed);
    window.addEventListener(COOKIE_CONSENT_EVENT, countAppOpen);
    return () => {
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", installed);
      window.removeEventListener(COOKIE_CONSENT_EVENT, countAppOpen);
    };
  }, []);
  return null;
}

export function InstallMenuAction({ className = "", iconClass = "" }) {
  const t = useTranslations("modals.install_prompt");
  const hydrated = useHydrated();
  const deferred = useSyncExternalStore(subscribeToPrompt, () => nativePrompt, () => null);
  const [showInstructions, setShowInstructions] = useState(false);
  const standalone = hydrated && isInstalledApp();
  const ios = hydrated && isAppleTouchDevice();
  const inApp = hydrated && isInAppBrowser();
  if (!hydrated || standalone || (!ios && !inApp && !deferred)) return null;

  const start = () => {
    if (deferred || !showInstructions) trackEvent("install_row_clicked", { way: deferred ? "browser_prompt" : inApp ? "in_app" : "ios_steps" });
    if (deferred) {
      try {
        void Promise.resolve(deferred.prompt()).catch(() => { /* the browser refused its own install prompt: the row stays, she can tap again */ });
        void Promise.resolve(deferred.userChoice)
          .then((choice) => { if (choice) trackEvent("install_prompt_answered", { outcome: choice.outcome }); })
          .catch(() => { /* no answer from the prompt: the answer is not counted */ });
      } finally {
        publishPrompt(null);
      }
    } else {
      setShowInstructions((value) => !value);
    }
  };

  return (
    <li className="border-b border-border last:border-b-0" data-testid="install-menu-action">
      <Pressable type="button" className={className} onClick={start}
        aria-expanded={deferred ? undefined : showInstructions}
        aria-controls={!deferred && showInstructions ? "install-menu-instructions" : undefined}>
        <DeviceMobile size={20} className={iconClass} aria-hidden="true" />
        {t("title")}
      </Pressable>
      {showInstructions && !deferred && (
        <p id="install-menu-instructions" className="px-1 pb-3 text-sm text-fg-muted" role="status">
          {inApp ? t("in_app_instructions") : <IosAddToHomeSteps />}
        </p>
      )}
    </li>
  );
}

// The iPhone steps on one line, with the share glyph in place of the word
// (Sapir 23/12). Also under the orders push switch, where iPhone push needs
// the site on the home screen first.
export function IosAddToHomeSteps() {
  const t = useTranslations("modals.install_prompt");
  return t.rich("ios_instructions", {
    share: (text) => (
      // The word stays for screen readers.
      <Export size={18} weight="bold" className="inline-block align-text-bottom mx-0.5 text-text" role="img" aria-label={String(text)} />
    ),
    add: (text) => <strong>{text}</strong>,
  });
}

/** True on an iPhone or iPad browser tab (not the installed app). */
export function useIosBrowserTab() {
  const hydrated = useHydrated();
  if (!hydrated) return false;
  return !isInstalledApp() && isAppleTouchDevice();
}
