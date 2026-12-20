// The registration POST among every api.post call (MEH-4431 follow-up,
// 16/12/2026). The register form also POSTs /producer-identity-check 600 ms
// after a phone is typed (components/RegisterIdentityCheck.jsx). On a slow CI
// runner that check lands before submit, so a test that counted every POST, or
// read calls[0], went red (vitest-flaky, seed 4242: «called 2 times»).
export const REGISTER_URL = "/auth/register/producer";

/** @param {{ mock: { calls: unknown[][] } }} post the mocked api.post */
export function registerPosts(post) {
  return post.mock.calls.filter(([url]) => url === REGISTER_URL);
}
