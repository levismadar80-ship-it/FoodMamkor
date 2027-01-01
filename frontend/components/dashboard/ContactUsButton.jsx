// @ts-check
"use client";
/**
 * Module:   ContactUsButton
 * Purpose:  «כתבו לנו» anywhere in the owner dashboard: looks like a link and
 *           opens the one contact window (SupportContactSheet).
 * Does NOT: serve public pages; there the link goes to /contact.
 * Related:  components/SupportContactSheet.jsx
 * History:  MEH-4821 (creation; some dashboard links opened the window and
 *           others left for /contact, Sapir 01/01/2027)
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import SupportContactSheet from "@/components/SupportContactSheet";
import Pressable from "@/components/ui/Pressable";
import { useAuth } from "@/lib/auth-context";

/** With no children it says the window's own name. @param {{ children?: React.ReactNode, className?: string, "data-testid"?: string }} props */
export default function ContactUsButton({ children, className = "", "data-testid": testId }) {
  const [open, setOpen] = useState(false);
  const t = useTranslations("dashboard.producer.status.support");
  const user = useAuth()?.user;
  return (
    <>
      <Pressable type="button" tapArea className={`text-primary text-link focus-ring rounded ${className}`} onClick={() => setOpen(true)} data-testid={testId}>
        {children ?? t("heading")}
      </Pressable>
      {open && <SupportContactSheet canAsk={Boolean(user?.producer_id)} onClose={() => setOpen(false)} />}
    </>
  );
}
