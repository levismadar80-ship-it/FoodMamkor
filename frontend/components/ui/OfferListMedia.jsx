// @ts-check

/**
 * Purpose: The picture frame of an offer row: cover or thumbnail size.
 */
const SIZE = {
  cover: "h-[clamp(8rem,40vw,10rem)] overflow-hidden sm:h-auto sm:aspect-[16/9]",
  thumbnail: "my-3 me-3 h-14 w-14 rounded-md max-[359px]:me-2 sm:my-4 sm:me-4 sm:h-16 sm:w-16 md:h-20 md:w-20",
};

/** @param {{ variant: keyof typeof SIZE, className?: string } & import("react").HTMLAttributes<HTMLDivElement> & { "data-testid"?: string, "data-offer-media"?: string }} props */
export default function OfferListMedia({ variant, className, ...rest }) {
  return <div {...rest} data-offer-media={variant} className={["relative", SIZE[variant], className].filter(Boolean).join(" ")} />;
}
