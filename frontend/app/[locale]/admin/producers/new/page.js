// @ts-check
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import ProducerForm from "@/components/admin/ProducerForm";
import { useApi } from "@/lib/use-api";
import BackLink from "@/components/ui/BackLink";
import InlineMessage from "@/components/ui/InlineMessage";
import ExtensionPhotoPicker from "@/components/admin/ExtensionPhotoPicker";
import { askForPhotos, readImportHash, toFormPrefill } from "@/lib/extension-import";

/** MEH-4049: the extension's source → the message key that names it. */
const SOURCE_KEY = {
  instagram: "producers.form.fields.instagram",
  google_maps: "producers.new.import.source_google_maps",
};

export default function NewProducerPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const t = useTranslations("admin");
  // MEH-4049: details from the «הוסף למהמקור» Chrome extension ride in the
  // #fragment (never sent to the server). Read once, then cleared from the
  // address bar so a reload or a copied link does not carry them.
  const [imported, setImported] = useState(/** @type {import("@/lib/extension-import").ImportedBusiness | null} */ (null));
  // undefined = no photos coming · null = waiting for the extension · [] = none.
  const [photos, setPhotos] = useState(/** @type {string[] | null | undefined} */ (undefined));
  // MEH-3611: the profile picture the extension brought, put in as the logo.
  const [logo, setLogo] = useState("");
  // A ref, not only state: the fragment is gone after the first read, and
  // React may run this effect twice (Strict Mode).
  const importRef = useRef(/** @type {import("@/lib/extension-import").ImportedBusiness | null} */ (null));
  useEffect(() => {
    // Only once she is known to be an admin: a lapsed session goes to /login,
    // and a fragment cleared before that would lose the import.
    if (loading || user?.role !== "admin") return;
    importRef.current ??= readImportHash(window.location.hash);
    const found = importRef.current;
    if (!found) return;
    setImported(found);
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    if (!found.photos_key) return;
    setPhotos(null);
    return askForPhotos(window, found.photos_key, (got, profile) => {
      setPhotos(got);
      setLogo(profile);
    });
  }, [loading, user?.role]);

  useEffect(() => {
    if (!loading && (!user || user.role !== "admin")) router.push("/login");
  }, [user, loading, router]);

  // MEH-3818: the form draws once its category list is in, not before it
  // (ProducerForm reads the same cached key; field CLS p75 1.0, Sentry 25/11).
  const categories = useApi(user?.role === "admin" ? "/categories" : null);
  const prefill = useMemo(() => {
    if (!imported) return null;
    const list = Array.isArray(categories.data) ? categories.data : [];
    return toFormPrefill(imported, {
      categories: list,
      notes: {
        header: t("producers.new.import.notes_header", { source: t(SOURCE_KEY[imported.source]) }),
        source: t("producers.new.import.notes_source"),
        address: t("producers.new.import.notes_address"),
        externalCategory: t("producers.new.import.notes_category"),
        hours: t("producers.new.import.notes_hours"),
        photos: t("producers.new.import.notes_photos"),
      },
    });
  }, [imported, categories.data, t]);
  if (loading || !user || categories.isLoading) return null;

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      <div className="mb-6">
        <BackLink href="/admin?tab=producers" label={t("common.back")} />
        <h1 className="text-2xl font-bold mt-2">{t("producers.new.title")}</h1>
        <p className="text-muted text-sm mt-1">
          {t("producers.new.subtitle")}
        </p>
      </div>
      {imported && (
        <InlineMessage tone="info" variant="box" className="mb-6 rounded-md p-4" data-testid="extension-import-banner">
          {t("producers.new.import.banner", { source: t(SOURCE_KEY[imported.source]) })}
        </InlineMessage>
      )}
      <ProducerForm
        prefill={prefill}
        logoCandidate={logo || null}
        galleryExtra={
          imported && photos !== undefined
            ? (upload, busy) => (
                <ExtensionPhotoPicker photos={photos} source={t(SOURCE_KEY[imported.source])} upload={upload} busy={busy} />
              )
            : null
        }
      />
    </div>
  );
}
