// @ts-check
"use client";
/**
 * Module:   ShopOwnershipLine
 * Purpose:  «העסק שלכם? לניהול החנות», the last line of «אודות» on a live page
 *           that no account owns (Sapir chose the place and the words,
 *           31/12/2026). Opens the short request window.
 * Does NOT: decide who sees it: the server says so with the page
 *           (`can_request_ownership`), so it is there from the first frame.
 * Related:  AboutSection.jsx (mount) · components/OwnershipRequestModal.jsx ·
 *           backend/app/services/access_request.py can_request_ownership
 * History:  MEH-4590 (creation)
 */
import { useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { WindowLoading, windowChunk } from "@/components/ui/window-chunk";
import { trackEvent } from "@/lib/analytics";

const OwnershipRequestModal = dynamic(windowChunk(() => import("@/components/OwnershipRequestModal"), "OwnershipRequestModal"), { ssr: false, loading: WindowLoading });

/** @param {{ producerId: string }} props */
export default function ShopOwnershipLine({ producerId }) {
  const t = useTranslations("modals.ownership_request");
  const [open, setOpen] = useState(false);
  const show = () => {
    trackEvent("ownership_request_opened", { producer_id: producerId });
    setOpen(true);
  };
  return (
    <>
      <p className="mt-1 text-sm leading-[44px] text-fg-muted" data-testid="shop-ownership-line">
        {t.rich("line", {
          link: (chunks) => (
            <Pressable tapArea onClick={show} aria-haspopup="dialog" className="underline hover:text-text transition">
              {chunks}
            </Pressable>
          ),
        })}
      </p>
      {open && <OwnershipRequestModal onClose={() => setOpen(false)} producerId={producerId} />}
    </>
  );
}
