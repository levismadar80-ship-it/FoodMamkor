// @ts-check
"use client";
/**
 * Module:   lib/use-instant-profile-save
 * Purpose:  One dashboard field that saves the moment it changes: PUT
 *           /producers/me, tell the page, show «נשמר» for 3 s, and on failure
 *           put the old value back and show the server's message.
 * Does NOT: hold the field's value (the caller does) or render anything.
 * Related:  app/[locale]/producer/dashboard/edit/ReservistOwnedCard.jsx,
 *           app/[locale]/producer/dashboard/edit/cards/KashrutKitchenField.jsx.
 * History:  MEH-4379 — extracted when a second field needed the same shape
 *           (rule of two, MEH-3612).
 */
import { useState } from "react";
import api from "@/lib/api";
import { detailToMessage } from "@/lib/errors";

/**
 * @param {(patch: object) => void} onSave  the page's profile merge.
 * @param {string} fallbackError  shown when the server sends no message.
 */
export function useInstantProfileSave(onSave, fallbackError) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [errorMsg, setErrorMsg] = useState(/** @type {string | null} */ (null));

  /**
   * @param {object} payload  the fields to write.
   * @param {() => void} revert  puts the caller's value back on failure.
   */
  const save = async (payload, revert) => {
    setSaving(true);
    setSaved(false);
    setErrorMsg(null);
    try {
      await api.put("/producers/me", payload);
      onSave(payload);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      revert();
      setErrorMsg(detailToMessage(err?.response?.data?.detail) || fallbackError);
    } finally {
      setSaving(false);
    }
  };

  return { saving, saved, errorMsg, save };
}
