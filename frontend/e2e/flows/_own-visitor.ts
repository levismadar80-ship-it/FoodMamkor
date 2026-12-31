/**
 * Module:   _own-visitor
 * Purpose:  Each test comes from a visitor address of its own. The site's limits
 *           (sign-ups per hour, sign-ins per minute) count per address, and every
 *           test of a run shares one computer: the tenth sign-up was refused and
 *           a check of something else failed (MEH-4467).
 * Does NOT: change a limit. The backend reads the header only under
 *           TRUSTED_PROXY=1, which e2e.yml sets on its own local servers.
 * Used by:  test.use({ extraHTTPHeaders: ownVisitor }).
 */
import type { TestInfo } from "@playwright/test";

type Headers = { [key: string]: string };

export async function ownVisitor(
  // eslint-disable-next-line no-empty-pattern -- Playwright reads a fixture's needs from this pattern
  {}: object,
  use: (headers: Headers) => Promise<void>,
  info: TestInfo,
): Promise<void> {
  await use({ "x-real-ip": `10.${info.repeatEachIndex}.${info.parallelIndex}.${(Date.now() >> 3) % 250}` });
}
