// @ts-check

/**
 * Purpose: The picture frame of an offer row, in the size of an events row.
 */
const SIZE = {
  thumbnail: "my-4 me-4 h-20 w-20 rounded-md max-[359px]:me-2 md:my-5 md:h-28 md:w-28",
};

/** @param {{ variant: keyof typeof SIZE, className?: string } & import("react").HTMLAttributes<HTMLDivElement> & { "data-testid"?: string, "data-offer-media"?: string }} props */
export default function OfferListMedia({ variant, className, ...rest }) {
  return <div {...rest} data-offer-media={variant} className={["relative", SIZE[variant], className].filter(Boolean).join(" ")} />;
}
