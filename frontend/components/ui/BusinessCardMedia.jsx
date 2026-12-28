// @ts-check

/**
 * Shared photo and actions boundary for business cards. The media is the sole
 * source of photo contrast; saving a business never needs an image flag.
 * @param {import("react").ComponentPropsWithoutRef<"div"> & { hasPhoto: boolean }} props
 */
export function BusinessCardActionSurface({ hasPhoto, ...props }) {
  return <div data-testid="card-action-surface" {...props} data-card-action-surface="" data-card-photo={hasPhoto ? "" : undefined} />;
}

/** @param {import("react").ComponentPropsWithoutRef<"div">} props */
export function BusinessCardPhoto(props) {
  return <div {...props} data-business-card-media="" />;
}
