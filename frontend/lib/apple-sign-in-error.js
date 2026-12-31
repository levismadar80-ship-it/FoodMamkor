// @ts-check
/**
 * Module:   apple-sign-in-error
 * Purpose:  Did she leave Apple's window herself, or did the sign-in fail? Only
 *           a failure is said. Apple's script reports both the same way, as
 *           `{ error }`: `user_cancelled_authorize` for its «Cancel» (the one
 *           its documentation lists) and `popup_closed_by_user` for a closed
 *           window (seen in practice).
 * Related:  components/AppleAuthButton.jsx, ProducerOAuthButtons.jsx, IdentityReauth.jsx
 * History:  MEH-4467
 */
const LEFT = new Set(["user_cancelled_authorize", "popup_closed_by_user"]);

/** @param {any} failure what `signIn()` rejects with, or the failure event's `detail` */
export const leftAppleWindow = (failure) => LEFT.has(failure?.error);

/**
 * Opens Apple's window. When Apple's script never arrived (blocked, no network)
 * there is none to open, and the button must not just do nothing.
 * @param {() => void} notReady
 */
export function openAppleWindow(notReady) {
  // @ts-ignore: AppleID is a global of Apple's script.
  const apple = globalThis.AppleID;
  if (!apple) return notReady();
  // A failure is reported to the listeners of AppleIDSignInOnFailure.
  Promise.resolve(apple.auth.signIn()).catch(() => { /* Apple calls its AppleIDSignInOnFailure listeners for this failure, which show it */ });
}
