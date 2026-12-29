// @ts-check
/**
 * Module:   carried-email
 * Purpose:  The address typed on the sign-in page goes along to «שכחתי סיסמה»,
 *           so she does not type it twice (WCAG 2.2, 3.3.7).
 * Does NOT: put it in the URL (it would reach logs and analytics) or in browser
 *           storage: it lives in memory, is read once, and a reload forgets it.
 * Related:  app/[locale]/login/LoginClient.jsx (leaves it),
 *           app/[locale]/forgot-password/ForgotPasswordClient.jsx (takes it)
 * History:  MEH-4467 (creation)
 */

let carried = "";

/** @param {string} email */
export function carryEmail(email) {
  carried = email.trim();
}

/** @returns {string} the address left by the last page, or "" */
export function takeCarriedEmail() {
  const email = carried;
  carried = "";
  return email;
}
