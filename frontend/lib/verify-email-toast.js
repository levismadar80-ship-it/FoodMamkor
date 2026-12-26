// @ts-check
/**
 * Module:   verify-email-toast
 * Purpose:  The verified-email 403 where there is no room for
 *           UnverifiedEmailNotice (a product row, a page with nothing open):
 *           the same words and the same resend, in a toast.
 * Touches:  POST /auth/resend-verify, on the toast's button.
 * Related:  components/UnverifiedEmailNotice.jsx, lib/use-resend-verification.js
 * History:  MEH-4467 (24/12/2026)
 */
import api from "@/lib/api";
import { showToast } from "@/lib/toast";

// Long enough to read two lines and reach the button.
const VERIFY_TOAST_MS = 10000;
const TOO_MANY = 429;

/** @param {string} text @param {(key: string) => string} t a root translator */
export function showVerifyEmailToast(text, t) {
  const resend = () => api.post("/auth/resend-verify").then(
    () => showToast.success(t("auth.verify.sent")),
    (err) => showToast.error(t(err?.response?.status === TOO_MANY ? "auth.verify.rate_limited" : "error.try_again")),
  );
  showToast.info(text, { duration: VERIFY_TOAST_MS, action: { label: t("auth.verify.resend"), onClick: resend } });
}
