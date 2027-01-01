// @ts-check
/// <reference path="../types/browser-globals.d.ts" />
"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { leftAppleWindow, openAppleWindow } from "@/lib/apple-sign-in-error";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";
import { showToast } from "@/lib/toast";
import { useGoogleCodeSignIn } from "@/lib/use-google-code-sign-in";
import GoogleButton from "@/components/ui/GoogleButton";
import { env } from "@/lib/env";
import Pressable from "@/components/ui/Pressable";

/**
 * MEH-170 — Google + Apple buttons for Step 0 of /register/producer.
 *
 * Calls POST /auth/register/producer/oauth (distinct from the consumer
 * /auth/google and /auth/apple endpoints). The producer-specific
 * endpoint returns 409 when the user already has a producer linked,
 * which lets us redirect to /login instead of silently logging in.
 *
 * Re-uses the consumer flow's Google button and code swap (MEH-3690: our own
 * button, lib/use-google-code-sign-in.js) and the Apple JS SDK. Renders nothing when the provider client_id
 * is missing, so local dev without OAuth creds stays functional via
 * the email/password path below.
 */

export default function ProducerOAuthButtons({ onSuccess, onError }) {
  const t = useTranslations("auth.oauth");
  const googleId = env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const appleId = env.NEXT_PUBLIC_APPLE_CLIENT_ID;
  const appleRedirect = env.NEXT_PUBLIC_APPLE_REDIRECT_URI;

  const [loading, setLoading] = useState(/** @type {"google" | "apple" | null} */ (null));

  const finish = async (provider, id_token, name) => {
    setLoading(provider);
    try {
      const res = await api.post("/auth/register/producer/oauth", {
        provider,
        id_token,
        ...(name ? { name } : {}),
      });
      localStorage.setItem("token", res.data.access_token);
      onSuccess?.();
    } catch (err) {
      const status = err.response?.status;
      const detail = err.response?.data?.detail;
      if (status === 409) {
        // Already-producer OR email-password-collision both land on 409.
        // Toast survives the router.push to /login (parent's onError
        // redirects but drops the message); without it the user lands
        // on /login with no context and the OAuth button looks broken.
        const msg = detailToMessage(detail) || t("producer_already_account");
        showToast.error(msg);
        onError?.(msg, { redirectToLogin: true });
      } else if (status === 429) {
        onError?.(t("rate_limited"));
      } else if (status === 401) {
        onError?.(t("connection_failed"));
      } else {
        onError?.(detailToMessage(detail) || t("generic_error"));
      }
    } finally {
      setLoading(null);
    }
  };

  // MEH-3690: our own button. The code swap hands back the same Google ID
  // token the rendered button used to, so the producer endpoint is unchanged.
  const google = useGoogleCodeSignIn(googleId, {
    onIdToken: (idToken) => finish("google", idToken),
    onError: (err) => {
      // @ts-ignore — an axios error carries response.data.detail; anything else has none.
      onError?.(detailToMessage(err?.response?.data?.detail) || t("google_error"));
    },
  });

  // Apple JS — mount the SDK, listen to success/failure events, forward
  // to our producer endpoint.
  useEffect(() => {
    if (!appleId || typeof window === "undefined") return;
    const script = document.createElement("script");
    script.src =
      "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";
    script.async = true;
    script.onload = () => {
      window.AppleID?.auth.init({
        clientId: appleId,
        scope: "name email",
        redirectURI: appleRedirect || window.location.origin,
        usePopup: true,
      });
    };
    document.body.appendChild(script);

    const handleSuccess = (event) => {
      const { authorization, user } = event.detail || {};
      if (!authorization?.id_token) return;
      const name = user
        ? `${user.name?.firstName || ""} ${user.name?.lastName || ""}`.trim()
        : null;
      finish("apple", authorization.id_token, name || null);
    };
    const handleFailure = (event) => {
      if (!leftAppleWindow(event.detail)) {
        onError?.(t("apple_error"));
      }
    };
    document.addEventListener("AppleIDSignInOnSuccess", handleSuccess);
    document.addEventListener("AppleIDSignInOnFailure", handleFailure);
    return () => {
      script.remove();
      document.removeEventListener("AppleIDSignInOnSuccess", handleSuccess);
      document.removeEventListener("AppleIDSignInOnFailure", handleFailure);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the Apple script loads once per id and address; finish, onError and t are read when the event fires
  }, [appleId, appleRedirect]);

  if (!googleId && !appleId) return null;

  return (
    <div className="space-y-3" aria-busy={loading ? "true" : "false"}>
      <p className="text-sm font-semibold text-text">{t("producer_quick_signup")}</p>
      {googleId && (
        <GoogleButton
          onClick={google.start}
          loading={loading === "google" || google.busy}
          busy={loading !== null}
          label={t("google_continue")}
          testId="producer-google-button"
          size="lg"
        />
      )}
      {appleId && (
        <Pressable
          type="button"
          onClick={() => openAppleWindow(() => onError?.(t("apple_error")))}
          loading={loading === "apple"}
          disabled={loading !== null || google.busy}
          spinnerSize={22}
          className="w-full bg-black text-white py-3 rounded-sm hover:bg-gray-900 transition font-medium flex items-center justify-center gap-2 focus-visible:ring-2 focus-visible:ring-black/40 min-h-[48px] disabled:opacity-50"
          aria-label={t("apple_continue")}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
          </svg>
          {t("apple_continue")}
        </Pressable>
      )}
      <p className="text-xs text-fg-muted text-center">
        {t("producer_only_email_name")}
      </p>
      <div className="flex items-center gap-3 pt-2">
        <div className="flex-1 h-px bg-border" />
        <span className="text-xs text-fg-muted">{t("or")}</span>
        <div className="flex-1 h-px bg-border" />
      </div>
    </div>
  );
}
