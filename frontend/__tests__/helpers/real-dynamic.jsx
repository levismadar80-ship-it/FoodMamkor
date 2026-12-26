// @ts-check
/**
 * Module:   real-dynamic (test helper)
 * Purpose:  A `next/dynamic` stand-in that shows the real component for the
 *           overlays a test names, and a marker (or nothing) for the rest.
 * Why:      four tests imported the real overlay INSIDE the `next/dynamic` mock.
 *           The mock then waited for the overlay, and once an overlay itself
 *           used `next/dynamic` (ProductSheet, through LazyLightbox, 24/12/2026)
 *           the overlay waited for the mock: the file hung with no error. Here
 *           the mock imports nothing, and the overlay is looked up on render.
 * Usage:    vi.mock("next/dynamic", async () => ({
 *             default: (await import("./helpers/real-dynamic")).realDynamic(() => <div />),
 *           }));
 *           …after the imports: showReal({ ProductSheet });
 * History:  MEH-4467 (creation).
 */

/** @type {Map<string, import("react").ElementType>} */
const real = new Map();

/** @param {Record<string, import("react").ElementType>} components by the name in the loader's import path */
export function showReal(components) {
  for (const [name, component] of Object.entries(components)) real.set(name, component);
}

/** @param {import("react").ElementType | null} [other] what every other lazy component shows */
export function realDynamic(other = null) {
  return (/** @type {Function} */ loader) => {
    const source = String(loader);
    return function LoadedNow(/** @type {any} */ props) {
      const name = [...real.keys()].find((n) => source.includes(n));
      const Shown = name ? real.get(name) : other;
      return Shown ? <Shown {...props} /> : null;
    };
  };
}
