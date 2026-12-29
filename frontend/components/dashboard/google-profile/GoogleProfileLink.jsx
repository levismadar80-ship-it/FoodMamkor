// @ts-check
"use client";

/**
 * Module:   GoogleProfileLink
 * Purpose:  Find the business's own Google profile and link it, or unlink it
 *           (MEH-3641). The server accepts a link only when the Google name or
 *           phone matches the business; its Hebrew refusal is shown as is.
 * Touches:  GET /producers/me/google-profile/candidates · PUT /producers/me/google-profile
 * Does NOT: the comparison — GoogleProfileCheck.jsx, shown once linked.
 * History:  MEH-3641 (creation)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";

import api from "@/lib/api";
import { detailToMessage, errorMessage } from "@/lib/errors";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Heading from "@/components/ui/Heading";
import Input from "@/components/ui/Input";
import InlineMessage from "@/components/ui/InlineMessage";
import SHARED from "@/lib/server-constants.json";

/**
 * The shared mapper turns every 5xx into «השרת לא זמין»; a 503 here is the
 * server saying Google cannot be asked, and its Hebrew says exactly that.
 * @param {any} err
 * @param {(key: string) => string} tError
 */
export function googleErrorMessage(err, tError) {
  const res = err?.response;
  return (res?.status === 503 && detailToMessage(res.data?.detail)) || errorMessage(err, tError);
}

/**
 * @typedef {{ place_id: string, display_name?: string | null, formatted_address?: string | null }} Candidate
 * @param {{ linked: boolean, onChange: (placeId: string | null) => void }} props
 */
export default function GoogleProfileLink({ linked, onChange }) {
  const t = useTranslations("google_profile");
  const tError = useTranslations("error");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState(/** @type {Candidate[] | null} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));

  const search = async () => {
    setBusy(true);
    setError(null);
    try {
      const params = query.trim() ? { q: query.trim() } : undefined;
      const { data } = await api.get("/producers/me/google-profile/candidates", { params });
      setFound(data.candidates);
    } catch (err) {
      setFound(null);
      setError(googleErrorMessage(err, tError));
    } finally {
      setBusy(false);
    }
  };

  /** @param {string | null} placeId */
  const save = async (placeId) => {
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.put("/producers/me/google-profile", { google_place_id: placeId });
      setFound(null);
      onChange(data.google_place_id);
    } catch (err) {
      setError(googleErrorMessage(err, tError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card as="section" padding="lg" data-testid="google-profile-link">
      <Heading level={2} size={3} className="mb-3">{t("link_title")}</Heading>
      {linked ? (
        <div className="flex flex-wrap items-center gap-3">
          <InlineMessage tone="success" size="sm" data-testid="google-profile-linked">{t("linked")}</InlineMessage>
          <Button variant="secondary" size="sm" busy={busy} onClick={() => save(null)} data-testid="google-profile-unlink">
            {t("unlink")}
          </Button>
        </div>
      ) : (
        <>
          <p data-testid="google-profile-not-linked" className="text-sm text-fg-muted mb-4">{t("not_linked")}</p>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              search();
            }}
          >
            <div className="flex-1 min-w-[min(12rem,100%)]">
              <Input
                label={t("search_label")}
                aria-describedby="google-profile-query-hint"
                value={query}
                maxLength={SHARED.google_search_query_max}
                onChange={(/** @type {any} */ e) => setQuery(e.target.value)}
                data-testid="google-profile-query"
              />
            </div>
            <Button type="submit" loading={busy} className="w-full sm:w-auto" data-testid="google-profile-search">
              {t("search")}
            </Button>
            {/* Not the field's own helper text: from sm the button lines up with the box. */}
            <p id="google-profile-query-hint" className="basis-full text-xs text-fg-muted">{t("search_helper")}</p>
          </form>
          {found && found.length === 0 && (
            <p data-testid="google-profile-none" className="mt-4 text-sm text-fg-muted">{t("none")}</p>
          )}
          {found && found.length > 0 && (
            // MEH-4467: candidates between lines, not a framed box each inside the card.
            <ul data-testid="google-profile-candidates" className="mt-4 divide-y divide-border border-y border-border">
              {found.map((c) => (
                <li key={c.place_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-medium text-text">{c.display_name || c.place_id}</p>
                    {c.formatted_address && <p className="text-sm text-fg-muted">{c.formatted_address}</p>}
                  </div>
                  <Button size="sm" busy={busy} onClick={() => save(c.place_id)} data-testid="google-profile-pick">
                    {t("pick")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {error && (
        <InlineMessage tone="error" size="sm" className="mt-3" data-testid="google-profile-error">{error}</InlineMessage>
      )}
    </Card>
  );
}
