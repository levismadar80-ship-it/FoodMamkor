// @ts-check
"use client";

import { useEffect, useState } from "react";
import { CheckCircle, Info, WarningCircle } from "@phosphor-icons/react";
import { closeToast, getToasts, holdToast, releaseToast, subscribe } from "@/lib/toast";
import { Link } from "@/i18n/navigation";
import Pressable from "@/components/ui/Pressable";
import { uiNames } from "@/components/ui/UiNames";

const ICON_SIZE = 18;

// MEH-685: default icon per semantic type. A toast's own `icon` (passed via
// showToast.success(msg, { icon })) overrides this. Icons inherit the toast's
// white text via currentColor — no explicit color needed.
const DEFAULT_ICONS = {
  success: <CheckCircle size={ICON_SIZE} weight="fill" />,
  error: <WarningCircle size={ICON_SIZE} weight="fill" />,
  info: <Info size={ICON_SIZE} weight="fill" />,
};

const windowIsOpen = () => document.querySelector('[role="dialog"][aria-modal="true"]') !== null;

/**
 * Renders the toast queue fixed to the bottom-center of the viewport.
 * Listens to the module-level toast store. Mount once in layout.js.
 */
export default function Toaster() {
  const [toasts, setToasts] = useState([]);
  // MEH-4467: an action inside an open window answers in a toast. Under the
  // window (z-toast) a phone sheet hid it completely, so a failed action looked
  // like a button that does nothing. While a window is open the stack goes above
  // it, and to the top of the screen, away from the window's own buttons.
  const [overWindow, setOverWindow] = useState(false);

  useEffect(() => {
    const update = () => {
      const now = [...getToasts()];
      setToasts(now);
      // Up once, up until the stack is empty: moving it back would take a message
      // away from the pointer or the focus that is on it.
      setOverWindow((up) => now.length > 0 && (up || windowIsOpen()));
    };
    update();
    const unsubscribe = subscribe(update);
    return () => {
      unsubscribe();
    };
  }, []);

  // A window that opens while a message is up would cover it: the store says
  // nothing then, so the page is watched, only while there is such a message.
  // A window that closes moves nothing: a message does not jump while it is read.
  const watching = toasts.length > 0 && !overWindow;
  useEffect(() => {
    if (!watching) return undefined;
    const observer = new MutationObserver(() => {
      if (windowIsOpen()) setOverWindow(true);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [watching]);

  // The move draws the stack anew (its `key`), so a pointer or a focus that was
  // holding a message is gone without saying so: every message gets its time.
  useEffect(() => {
    if (overWindow) getToasts().forEach((t) => releaseToast(t.key));
  }, [overWindow]);

  if (toasts.length === 0) return null;

  return (
    <div
      // A stack that jumps from the bottom to the top is a layout shift (0.18
      // on a phone, 29/12); a stack drawn anew at the top is not.
      key={overWindow ? "over-window" : "page"}
      // MEH-1499: the mobile bottom offset consumes CookieBanner's
      // `--cookie-banner-h` (published on <html> via ResizeObserver, MEH-850) so a
      // toast stacks ABOVE the consent banner while it's mounted and returns to
      // exactly bottom-20 (5rem) when the var is absent — no leftover gap.
      // Without this the toast (z-2000) covered the banner's (z-1100) accept/
      // decline buttons: both anchor to 80px on mobile. Precedent: the same
      // clearance pattern in ChatWidget.jsx:183 + BackToTop.jsx:31. `md:` (desktop)
      // is left unchanged.
      // MEH-1367 (Sapir decision — content-width with a floor+ceiling). The width
      // authority lives on the toast ITEM, not this container: a `fixed` element
      // with `width:fit-content` + a 50% start-inset only ever gets ~half the
      // viewport (~187px @375) of layout width, below the 16rem floor — so `w-fit`
      // here floored every long toast at 256px and never reached the ceiling
      // (measured: cssLeft 187.5px, computedW 256px, item max-content 382px). Fix:
      // give the container a viewport-driven width (`w-[92vw] max-w-[28rem]`) and
      // `items-center` so the flex column does not stretch its child; the item
      // sizes itself via `w-fit min-w-[min(16rem,100%)] max-w-full` (below), so short toasts
      // stay snug at the 16rem floor and long ones fill up to 92vw/28rem (~2 lines).
      // MEH-2148: the 5rem was a static copy of the nav clearance; derived now,
      // with 5rem kept as the fallback so a pre-hydration or desktop render is
      // byte-identical to before. `md:bottom-6` and the cookie term unchanged.
      // The className is a template literal (MEH-4467), which no-restricted-syntax
      // does not read, so it needs no eslint-disable; the RTL guard still does.
      // rtl-ok: horizontal centering idiom
      className={`fixed left-1/2 -translate-x-1/2 w-[92vw] max-w-[28rem] flex items-center gap-2 pointer-events-none ${
        overWindow
          ? "top-[max(1rem,env(safe-area-inset-top))] z-toast-over-window flex-col"
          : "vv-pin bottom-[calc(var(--bottom-nav-clearance,5rem)+var(--cookie-banner-h,0px)+var(--action-bar-h,0px))] md:bottom-[calc(1.5rem+var(--action-bar-h,0px))] z-toast flex-col-reverse"
      }`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {toasts.map((t) => {
        // MEH-685: bespoke icon wins; otherwise default for the type.
        // start-of-row position is handled by the flex `gap-3` (RTL-safe — no
        // physical margin). aria-hidden: the message text carries meaning.
        const icon = t.icon ?? DEFAULT_ICONS[t.type] ?? null;
        return (
        <div
          key={t.id}
          onPointerEnter={() => holdToast(t.key)}
          onPointerLeave={() => releaseToast(t.key)}
          onFocus={() => holdToast(t.key)}
          onBlur={() => releaseToast(t.key)}
          className={[
            "pointer-events-auto w-fit min-w-[min(16rem,100%)] max-w-full px-5 py-3 rounded-md shadow-lg text-sm font-medium flex flex-wrap items-center gap-3",
            "animate-[toast-in_200ms_ease-out]",
            t.type === "error"
              ? "bg-danger-600 text-white"
              : t.type === "info"
                ? "bg-primary-dark text-white"
                : "bg-primary text-white",
          ].join(" ")}
        >
          {icon && (
            <span className="shrink-0 flex items-center" aria-hidden="true">
              {icon}
            </span>
          )}
          <span className="max-w-full flex-1 break-words">{uiNames(t.message)}</span>
          {t.action?.onClick && (
            <Pressable
              onClick={() => {
                closeToast(t.key);
                t.action.onClick();
              }}
              className="-my-3 -me-3 min-h-touch px-3 underline underline-offset-2 font-semibold whitespace-nowrap rounded-md hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current"
              data-testid="toast-action"
            >
              {t.action.label}
            </Pressable>
          )}
          {/* Pressed: its job is done, and it must not follow the person to the page it named. */}
          {t.action?.href && (
            <Link
              href={t.action.href}
              onClick={() => closeToast(t.key)}
              className="-my-3 -me-3 inline-flex min-h-touch items-center px-3 underline underline-offset-2 font-semibold whitespace-nowrap rounded-md hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current"
              data-testid="toast-action"
            >
              {t.action.label}
            </Link>
          )}
        </div>
        );
      })}
      <style jsx>{`
        @keyframes toast-in {
          from {
            opacity: 0;
            transform: translateY(8px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
      `}</style>
    </div>
  );
}
