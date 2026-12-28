// @ts-check
"use client";
/**
 * Module:   BusinessTagline
 * Purpose:  The business's one-line description under its name. It is cut
 *           after two lines with «עוד» at the end of the last one, as an app store does; a tap
 *           opens the rest in place.
 * Does NOT: change the owner's text, or take the hidden part out of the page:
 *           search engines and screen readers get all of it.
 * Related:  ProducerHeader.jsx (mount), AboutSection.jsx (the long text)
 * History:  MEH-4467 (creation, Sapir 28/12)
 */
import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { hebrewLang } from "@/lib/hebrew-lang";

// The text fades out before the word, so no letter is cut in half.
const OVER_TEXT =
  "absolute bottom-0 end-0 ps-10 from-transparent via-surface-card via-60% to-surface-card rtl:bg-gradient-to-l ltr:bg-gradient-to-r";
/** @param {{ text: string, className?: string }} props */
export default function BusinessTagline({ text, className = "" }) {
  const t = useTranslations("producer.detail");
  const id = useId();
  const textRef = useRef(/** @type {HTMLParagraphElement | null} */ (null));
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);

  // Measured, not guessed from the length: a button that opens nothing is worse
  // than none. It lies over the text, so its arrival moves nothing. Only while
  // closed: an open text never overflows, and the button must stay to close it.
  useEffect(() => {
    const el = textRef.current;
    if (!el || open) return undefined;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);

  return (
    <div className={`relative max-w-read ${className}`}>
      <p
        ref={textRef}
        id={id}
        data-testid="business-tagline"
        // MEH-2596: a muted deck under the name, not body text.
        className={`text-base leading-relaxed text-fg-muted ${open ? "" : "line-clamp-2"}`}
        lang={hebrewLang(text)}
      >
        <bdi>{text}</bdi>
      </p>
      {cut && (
        <Pressable
          tapArea
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={id}
          aria-label={t(open ? "sections.products.show_less" : "sections.about_more")}
          data-testid="business-tagline-toggle"
          className={`rounded text-base font-semibold leading-relaxed text-primary-dark focus-visible:ring-2 focus-visible:ring-primary ${open ? "" : OVER_TEXT}`}
        >
          {t(open ? "contact_card.less" : "contact_card.more")}
        </Pressable>
      )}
    </div>
  );
}
