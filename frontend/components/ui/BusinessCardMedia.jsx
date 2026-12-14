// @ts-check

/**
 * Shared photo and actions boundary for business cards. The media is the sole
 * source of photo contrast; saving a business never needs an image flag.
 * @param {import("react").ComponentPropsWithoutRef<"div">} props
 */
export function BusinessCardActionSurface(props) {
  return <div {...props} data-card-action-surface="" />;
}

/** @param {import("react").ComponentPropsWithoutRef<"div"> & { hasPhoto: boolean }} props */
export function BusinessCardPhoto({ hasPhoto, ...props }) {
  return <div {...props} data-business-photo={hasPhoto ? "" : undefined} />;
}
