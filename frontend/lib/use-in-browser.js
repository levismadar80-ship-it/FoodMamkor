// @ts-check
/**
 * Module:   use-in-browser
 * Purpose:  `false` on the server and while hydrating, `true` after, with no
 *           setState in an effect: for a client section whose content depends
 *           on the visitor's clock or storage, so the server HTML and the
 *           hydration render agree (React 418).
 * Related:  app/[locale]/login/LoginClient.jsx:124 and
 *           lib/use-duplicate-source.js:34 use the same useSyncExternalStore
 *           shape inline.
 * History:  MEH-3994 (creation, for HomeHolidayStory).
 */
"use client";

import { useSyncExternalStore } from "react";

const subscribeNever = () => () => {};
const onClient = () => true;
const onServer = () => false;

export default function useInBrowser() {
  return useSyncExternalStore(subscribeNever, onClient, onServer);
}
