// @ts-check
import { SWRConfig } from "swr";

/**
 * A render wrapper for a screen that reads through lib/use-api.js (SWR): each
 * render gets its own cache and no deduping, so no test sees the answer an
 * earlier test cached (MEH-4467).
 * Usage: render(<Page />, { wrapper: FreshSwr })
 * @param {{ children?: import("react").ReactNode }} props
 */
export function FreshSwr({ children }) {
  return (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>
  );
}
