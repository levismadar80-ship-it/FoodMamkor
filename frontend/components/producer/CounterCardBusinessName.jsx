// @ts-check
"use client";

/**
 * Module:   CounterCardBusinessName
 * Purpose:  The business's own name on the rescue counter card's brand row,
 *           so the card by the till says whose card it is (Sapir 04/12).
 * Touches:  GET /producers/me through useUserApi (shared cache with the rest
 *           of the dashboard) — nothing else.
 * Does NOT: gate the page. The counter-card page stays a server component
 *           behind the dashboard layout's role guard; this only reads a name.
 * Related:  app/[locale]/producer/dashboard/rescue/counter-card/page.js (the
 *           only caller) · components/producer/print-kit/PrintKitLayouts.jsx
 *           (the same name treatment on the QR kit).
 * History:  MEH-4314 (creation).
 *
 * Until the name arrives (or if the read fails) the slot stays empty; the
 * row's height is set by the logo beside it, so nothing moves when it lands.
 */

import { useUserApi } from "@/lib/use-api";

export default function CounterCardBusinessName() {
  const { data } = useUserApi("/producers/me");
  const name = typeof data?.name === "string" ? data.name.trim() : "";
  return (
    <span
      data-testid="counter-card-business-name"
      className="flex-1 min-w-24 print:min-w-0 font-headline-md text-xl print:text-2xl font-bold text-primary leading-tight line-clamp-2 break-words"
    >
      {name}
    </span>
  );
}
