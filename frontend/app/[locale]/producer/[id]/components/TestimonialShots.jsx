// @ts-check
"use client";

/**
 * Module:   TestimonialShots
 * Purpose:  «מה לקוחות כתבו לנו» on the business page, right after «מוצרים»: the
 *           customer-praise screenshots the admin approved (MEH-4271), as a
 *           side-scrolling row of tall cards; a tap opens them full size.
 * Does NOT: count as reviews. It never touches the rating, the review count
 *           or the review JSON-LD, and the «!» beside the heading says the
 *           business chose them and mehamakor did not check them (CPFTA draft
 *           guidance on online reviews, א.2 / ג.2). It renders nothing with 0.
 * Design:   the row idiom of image-testimonial walls (Superhuman, Startup
 *           Coffee) and review-photo rows (Etsy, Google Maps): fixed cards
 *           in a 3:4 frame cropped from the TOP (a chat reads from its top),
 *           the next card peeking so the row reads as scrollable, scroll-snap,
 *           and the shared Lightbox for the full screenshot.
 * Related:  components/Lightbox.jsx · components/ImageGallery.jsx (thumb →
 *           Lightbox) · backend/app/schemas/producer_out.py
 *           `_approved_testimonials_only` (the only gate on what reaches here).
 * History:  MEH-4271 (creation, chunk 5).
 */
import { surfaceLook } from "@/components/ui/surface-look";
import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Lightbox from "@/components/LazyLightbox";
import ImageWithFallback from "@/components/ImageWithFallback";
import IconButton from "@/components/ui/IconButton";
import SectionHeading from "@/components/ui/SectionHeading";
import Popover from "@/components/ui/Popover";
import { WarningCircle } from "@phosphor-icons/react";

/** The «!» beside the heading. @param {{ text: string }} props */
function NotVerifiedNote({ text }) {
  return (
    // ui/Popover, not ui/Tooltip: Tooltip opens on focus AND toggles on click,
    // so a tap on a focusable button opens and closes it in one go.
    <Popover
      trigger={
        <IconButton label={text} data-testid="testimonial-shots-note" className="inline-flex text-fg-muted hover:text-text rounded-full">
          <WarningCircle size={18} aria-hidden="true" />
        </IconButton>
      }
      overlay
      contentClassName="w-60"
      contentTestId="testimonial-shots-note-text"
    >
      {text}
    </Popover>
  );
}

/** @param {{ images?: string[] | null }} props */
export default function TestimonialShots({ images }) {
  const t = useTranslations("producer.detail.testimonials");
  const [openAt, setOpenAt] = useState(/** @type {number | null} */ (null));
  const lastTapped = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const list = images ?? []; // the schema allows null (lib/schemas.js)
  if (list.length === 0) return null;
  const count = list.length;

  return (
    <section className="mt-8" data-testid="testimonial-shots" aria-labelledby="testimonial-shots-heading">
      {/* Sapir 09/12: the disclosure opens from a small «!» (tap / hover /
          focus); the button is named with the full sentence for screen readers. */}
      <div className="flex items-center gap-1.5 mb-3">
        <SectionHeading size="content" id="testimonial-shots-heading">{t("heading")}</SectionHeading>
        <NotVerifiedNote text={t("label")} />
      </div>
      {/* -mx/px: the row bleeds to the screen edge so the next card peeks.
          MEH-3080 (12/12): pt-1/-mt-1, and md:-mx-1/md:px-1 in place of
          md:mx-0/md:px-0, keep each shot's 4px focus ring inside the
          scrollport (`overflow-x: auto` clips both axes); nothing moves. */}
      <ul className="relative flex gap-3 overflow-x-auto snap-x snap-mandatory pt-1 -mt-1 pb-2 -mx-4 px-4 scroll-px-4 md:-mx-1 md:px-1 md:scroll-px-1" data-testid="testimonial-shots-row">
        {list.map((src, i) => (
          <li key={src} className="snap-start shrink-0">
            <IconButton
              label={t("open", { n: i + 1, count })}
              onClick={(e) => {
                lastTapped.current = e.currentTarget;
                setOpenAt(i);
              }}
              aria-haspopup="dialog"
              data-testid="testimonial-shot"
              className={`relative block w-36 md:w-44 aspect-[3/4] overflow-hidden focus-ring ${surfaceLook("white", "card")}`}
            >
              <ImageWithFallback src={src} alt="" fill sizes="(min-width: 768px) 176px, 144px" className="object-cover object-top" />
            </IconButton>
          </li>
        ))}
      </ul>
      {openAt !== null && (
        <Lightbox
          images={list}
          startIndex={openAt}
          onClose={() => {
            setOpenAt(null);
            lastTapped.current?.focus();
          }}
        />
      )}
    </section>
  );
}
