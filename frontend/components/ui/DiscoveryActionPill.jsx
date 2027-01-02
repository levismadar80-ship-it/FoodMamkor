// @ts-check
/** Shared face for navigation and disclosure actions in discovery.
 * The caller keeps its link/button semantics and this module keeps the visual
 * treatment consistent, including the larger hit target around the face.
 */
export const DISCOVERY_ACTION_TARGET =
  "group focus-ring inline-flex min-h-touch shrink-0 items-center rounded-full text-primary";

export function DiscoveryActionPill({ children }) {
  return (
    <span data-discovery-action-face=""
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-primary/30 bg-surface px-2 py-1 text-xs font-semibold leading-[18px] [&>svg]:max-h-3.5 [&>svg]:max-w-3.5 md:gap-1.5 md:px-2.5 md:py-1.5 md:text-sm md:leading-5 md:[&>svg]:max-h-none md:[&>svg]:max-w-none group-hover:border-primary group-hover:bg-primary/5">
      {children}
    </span>
  );
}
