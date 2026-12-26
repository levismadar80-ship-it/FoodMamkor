// @ts-check
"use client";

/**
 * use-press-job — what a button does from a press until the job it started
 * ends. Shared by ui/Button and ui/Pressable (MEH-4467).
 */
import { useEffect, useRef, useState } from "react";

/**
 * True from a press until the job it started ends. A press that started nothing
 * (it opened a question, or a check refused) is dropped once its event is over:
 * the timer runs after a form's `submit`, which follows the click in one task.
 * @param {boolean | undefined} busy
 */
export function usePressedWhile(busy) {
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (!pressed || busy) return undefined;
    const drop = setTimeout(() => setPressed(false), 0);
    return () => clearTimeout(drop);
  }, [pressed, busy]);
  return /** @type {const} */ ([pressed && Boolean(busy), () => setPressed(true)]);
}

/**
 * A disabled button loses focus, so after a send that failed the keyboard and
 * screen reader were left on <body>. Remember a press made from the button and
 * give the focus back when it is enabled again.
 * @param {boolean} isDisabled
 */
export function useFocusAfterPress(isDisabled) {
  const pressed = useRef(/** @type {HTMLButtonElement | null} */ (null));
  useEffect(() => {
    if (!isDisabled || !pressed.current) return undefined;
    // While it is disabled, a tap or a focus anywhere else means the person
    // moved on: a resend button waiting out a minute must not grab them back.
    const movedOn = (/** @type {Event} */ e) => {
      if (e.target !== pressed.current) pressed.current = null;
    };
    document.addEventListener("pointerdown", movedOn, true);
    document.addEventListener("focusin", movedOn, true);
    return () => {
      document.removeEventListener("pointerdown", movedOn, true);
      document.removeEventListener("focusin", movedOn, true);
    };
  }, [isDisabled]);
  useEffect(() => {
    if (isDisabled) return;
    const el = pressed.current;
    pressed.current = null;
    if (el?.isConnected && document.activeElement === document.body) el.focus({ preventScroll: true });
  }, [isDisabled]);
  return {
    onPress: (/** @type {import("react").SyntheticEvent<HTMLButtonElement>} */ e) => {
      pressed.current = document.activeElement === e.currentTarget ? e.currentTarget : null;
    },
    // Focus moved by the person, not by `disabled`: nothing to give back.
    onBlur: (/** @type {import("react").SyntheticEvent<HTMLButtonElement>} */ e) => {
      if (!e.currentTarget.disabled) pressed.current = null;
    },
  };
}
