// @ts-check
"use client";

/**
 * Module:   ApiErrorCopyBridge
 * Purpose:  MEH-1943 — give every `detailToMessage` call on the site the
 *           `error.api.<code>` copy from messages/*.json, by registering
 *           `defaultCodeResolver(t)` once. The backend's `message` then stays
 *           a plain fallback and never has to repeat he.json word for word.
 * Renders:  nothing.
 * Related:  lib/errors.js (`registerApiErrorResolver`, `defaultCodeResolver`),
 *           backend/app/api_errors.py, scripts/checks/lib/backend_error_copy.py.
 */

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { defaultCodeResolver, registerApiErrorResolver } from "@/lib/errors";

export default function ApiErrorCopyBridge() {
  const t = useTranslations("error");
  useEffect(() => {
    registerApiErrorResolver(defaultCodeResolver(t));
    return () => registerApiErrorResolver(undefined);
  }, [t]);
  return null;
}
