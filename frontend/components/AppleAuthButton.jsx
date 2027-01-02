// @ts-check
/// <reference path="../types/browser-globals.d.ts" />
"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { leftAppleWindow, openAppleWindow } from "@/lib/apple-sign-in-error";
import { PasskeyStepRequired, useAuth } from "@/lib/auth-context";
import { usePathname, useRouter } from "@/i18n/navigation";
import { env } from "@/lib/env";
import { useLatestRef } from "@/lib/use-latest-ref";
import { formErrorMessage } from "@/lib/errors";
import AppleButton from "@/components/ui/AppleButton";

/** @param {{ onSuccess?: (idToken: string, me: any) => void, onError?: (message: string, err?: unknown) => void, termsAccepted?: boolean }} props */
export default function AppleAuthButton({ onSuccess, onError, termsAccepted = false }) {
  const t = useTranslations("auth.oauth");
  const tError = useTranslations("error");
  const { loginWithApple, signInAgain } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const clientId = env.NEXT_PUBLIC_APPLE_CLIENT_ID;
  const redirectUri = env.NEXT_PUBLIC_APPLE_REDIRECT_URI;
  // MEH-2080: the listener below is bound once per clientId, so it reads the
  // checkbox through a ref — a box ticked after mount still counts.
  const termsRef = useLatestRef(termsAccepted);
  const againRef = useLatestRef(signInAgain);

  useEffect(() => {
    if (!clientId || typeof window === "undefined") return;

    const script = document.createElement("script");
    script.src = "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";
    script.async = true;
    script.onload = () => {
      window.AppleID?.auth.init({
        clientId,
        scope: "name email",
        redirectURI: redirectUri || window.location.origin,
        usePopup: true,
      });
    };
    document.body.appendChild(script);

    const handleAppleAuth = async (event) => {
      try {
        const { authorization, user } = event.detail;
        const name = user ? `${user.name?.firstName || ""} ${user.name?.lastName || ""}`.trim() : null;
        const me = await loginWithApple(authorization.id_token, name, { termsAccepted: termsRef.current });
        onSuccess?.(authorization.id_token, me);
      } catch (err) {
        // MEH-3305: the recovery-code form lives on /login (the ticket stays in
        // the auth context across the client-side move); on /login it shows in place,
        // and so it does in «sign in again», whose page must not go.
        if (err instanceof PasskeyStepRequired) {
          if (pathname !== "/login" && !againRef.current) router.push("/login");
          return;
        }
        onError?.(formErrorMessage(err, tError, t("apple_error")), err);
      }
    };

    const handleAppleError = (event) => {
      if (!leftAppleWindow(event.detail)) {
        onError?.(t("apple_error"));
      }
    };

    document.addEventListener("AppleIDSignInOnSuccess", handleAppleAuth);
    document.addEventListener("AppleIDSignInOnFailure", handleAppleError);

    return () => {
      script.remove();
      document.removeEventListener("AppleIDSignInOnSuccess", handleAppleAuth);
      document.removeEventListener("AppleIDSignInOnFailure", handleAppleError);
    };
  }, [clientId, termsRef]);

  if (!clientId) return null;

  return (
    <AppleButton label={t("apple_continue")} onClick={() => openAppleWindow(() => onError?.(t("apple_error")))} />
  );
}
