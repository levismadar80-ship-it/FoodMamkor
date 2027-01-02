// @ts-check
"use client";
/**
 * Module:   AccountSheetLazy
 * Purpose:  The account menu, downloaded at its first press: the bar and the
 *           header are on every page, and most visits never open it.
 * Used by:  components/BottomNav.jsx, components/HeaderAccountButton.jsx
 * Related:  components/AccountSheet.jsx, components/ui/window-chunk.jsx
 * History:  MEH-4821 (creation)
 */
import dynamic from "next/dynamic";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";

const AccountSheet = dynamic(windowChunk(() => import("@/components/AccountSheet"), "AccountSheet"), { ssr: false, loading: WindowLoading });

/** @param {import("react").ComponentProps<typeof import("@/components/AccountSheet").default>} props */
export default function AccountSheetLazy(props) {
  return props.open ? <AccountSheet {...props} /> : null;
}
