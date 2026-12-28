// MEH-4088: vitest stub for `next/root-params`. The real module is a
// placeholder the Next compiler replaces; imported as-is it throws ("should be
// replaced by the compiler"). Tests that load a page or layout mounting
// RouteMessagesProvider get the default locale here. Aliased in vitest.config.js.
export async function locale() {
  return "he";
}
