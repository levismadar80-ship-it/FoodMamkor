// @ts-check
/**
 * Route options only. The page is a Client Component, which cannot export them.
 */

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/** @param {{ children: import("react").ReactNode }} props */
export default function AdminProducerEditLayout({ children }) {
  return children;
}
