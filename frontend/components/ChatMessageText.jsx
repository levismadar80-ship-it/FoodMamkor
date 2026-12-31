// @ts-check
"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { splitNamedLinks, splitSiteLinks } from "@/lib/site-pages";
import { uiNames } from "@/components/ui/UiNames";

/**
 * ChatMessageText — an assistant answer with its site paths as links.
 *
 * The model writes a page as its path (backend/app/site_pages.py tells it
 * which); this swaps each known path for a link labelled with the page's name.
 * Unknown paths stay text (lib/site-pages.js). 20/11: «מחירון» had no link.
 * `links` are the businesses, group buys and experiences the server found for
 * this answer: each name in the text leads to its page (Sapir 26/12).
 *
 * @param {{ text: string, links?: Array<{ text: string, href: string }> }} props
 */
export default function ChatMessageText({ text, links = [] }) {
  const t = useTranslations("chat.pages");
  const parts = splitSiteLinks(text)
    .map((part) => (part.type === "text" ? splitNamedLinks(part.value, links) : [part]))
    .flat();
  return (
    <>
      {parts.map((part, i) =>
        part.type === "link" ? (
          <Link
            key={i}
            href={part.href}
            className="underline underline-offset-2 text-primary font-medium"
            data-testid="chat-site-link"
          >
            {"key" in part ? t(part.key) : part.label}
          </Link>
        ) : (
          <span key={i}>{uiNames(part.value)}</span>
        ),
      )}
    </>
  );
}
