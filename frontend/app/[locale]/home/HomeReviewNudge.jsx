// @ts-check
"use client";

/**
 * Module:   HomeReviewNudge
 * Purpose:  «איך היה אצל X?» on home for a visitor who contacted a business
 *           2–14 days ago, with «כתבו ביקורת» to that business's review form
 *           (MEH-4092: 17 of 18 live businesses had no review on 1/12/2026).
 * Touches:  GET /producers/{id} (one call, only when a contact qualifies);
 *           localStorage through lib/contact-history.js.
 * Does NOT: decide who may review — the business page's ReviewsSection and
 *           the server's contact gate do (MEH-2999 / MEH-2204). Renders
 *           nothing until mount, for 0 qualifying contacts, or when the
 *           business can't be read; after «לא עכשיו» or the CTA it never asks
 *           about that business again. Not about one with an open cart here:
 *           HomeOpenCart asks to finish that one.
 * Related:  HomeStaticBlocks.jsx HomeRecentlyViewed (sits just above it, with
 *           the other "pick up where you left off" band, MEH-912).
 * History:  MEH-4092 (creation).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import BusinessLink from "@/components/BusinessLink";
import api from "@/lib/api";
import { ProducerDetailSchema } from "@/lib/schemas";
import { producerPath } from "@/lib/producer-path";
import { pickReviewNudge, dismissReviewNudge } from "@/lib/contact-history";
import { listSavedCarts } from "@/lib/order-cart-saved";
import { Star } from "@phosphor-icons/react";
import Button, { buttonLook } from "@/components/ui/Button";
import Box from "@/components/ui/Box";

export default function HomeReviewNudge() {
  const tReviews = useTranslations("reviews");
  /** @type {[{id: string, name: string, href: string} | null, Function]} */
  const [target, setTarget] = useState(null);

  useEffect(() => {
    const id = pickReviewNudge(Date.now(), listSavedCarts().map((cart) => cart.producerId));
    if (!id) return;
    let alive = true;
    api
      .get(`/producers/${id}`)
      .then((res) => {
        const parsed = ProducerDetailSchema.safeParse(res.data);
        if (!alive || !parsed.success) return;
        const producer = parsed.data;
        const href = producerPath(producer, "reviews");
        if (producer.name && href) setTarget({ id, name: producer.name, href });
      })
      .catch(() => { /* no review nudge; lib/api.js reported a 5xx */ });
    return () => {
      alive = false;
    };
  }, []);

  if (!target) return null;

  const close = () => {
    dismissReviewNudge(target.id);
    setTarget(null);
  };

  return (
    <section
      className="max-w-7xl mx-auto px-4 pb-6"
      aria-labelledby="home-review-nudge-title"
      data-testid="home-review-nudge"
    >
      <Box tone="white" corner="card" className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
        <p id="home-review-nudge-title" className="text-base font-medium text-text">{tReviews("invite_title", { name: target.name })}</p>
        <div className="flex items-center gap-2">
          <BusinessLink
            href={target.href}
            onClick={() => dismissReviewNudge(target.id)}
            data-testid="home-review-nudge-write"
            className={buttonLook("primary", "md")}
          >
            <Star size={18} aria-hidden="true" />
            {tReviews("write_cta")}
          </BusinessLink>
          <Button variant="text" size="md" onClick={close} data-testid="home-review-nudge-later">
            {tReviews("invite_later")}
          </Button>
        </div>
      </Box>
    </section>
  );
}
