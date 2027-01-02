import { vi } from "vitest";

/**
 * The mocked api for the owner-link page: `open` answers the page's first read
 * (POST /auth/owner-invite/open) and `post` every other call, so a test can
 * say "nothing was sent" about `post` without counting the read.
 */
const OPEN = "/auth/owner-invite/open";

export function ownerLinkApi() {
  const open = vi.fn();
  const post = new Proxy(vi.fn(), {
    apply: (inner, self, args) => (args[0] === OPEN ? open(args[1]) : Reflect.apply(inner, self, args)),
  });
  return { default: { open, post } };
}
