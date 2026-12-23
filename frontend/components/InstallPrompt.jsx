// @ts-check
/// <reference path="../types/browser-globals.d.ts" />
"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { DeviceMobile, Export } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { useHydrated } from "@/lib/use-client-store";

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
    const installed = () => publishPrompt(null);
    window.addEventListener("beforeinstallprompt", capture);
    window.addEventListener("appinstalled", installed);
    return () => {
      window.removeEventListener("beforeinstallprompt", capture);
      window.removeEventListener("appinstalled", installed);
    };
  }, []);
  return null;
}

export function InstallMenuAction({ className = "", iconClass = "" }) {
  const t = useTranslations("modals.install_prompt");
  const hydrated = useHydrated();
  const deferred = useSyncExternalStore(subscribeToPrompt, () => nativePrompt, () => null);
  const [showInstructions, setShowInstructions] = useState(false);
  const standalone = hydrated && (window.matchMedia?.("(display-mode: standalone)")?.matches || navigator.standalone === true);
  const ios = hydrated && /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!hydrated || standalone || (!ios && !deferred)) return null;

  const start = () => {
    if (deferred) {
      try {
        void Promise.resolve(deferred.prompt()).catch(() => {});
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
          <IosAddToHomeSteps />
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
  const standalone = window.matchMedia?.("(display-mode: standalone)")?.matches || navigator.standalone === true;
  return !standalone && /iphone|ipad|ipod/i.test(navigator.userAgent);
}
