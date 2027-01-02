// @ts-check
"use client";
/**
 * Module:   WaitingOrdersCountLazy
 * Purpose:  WaitingOrdersCount, loaded only when it is drawn: it brings the
 *           orders client with it, and only an owner sees it.
 * Used by:  Header.jsx, HeaderSideSwitch.jsx, BottomNav.jsx, AccountSheet.jsx.
 * History:  MEH-4821 (creation, one loader in place of three)
 */
import dynamic from "next/dynamic";
import { optionalChunk } from "@/lib/optional-chunk";

export default dynamic(optionalChunk(() => import("@/components/WaitingOrdersCount"), "WaitingOrdersCount"), { ssr: false });
