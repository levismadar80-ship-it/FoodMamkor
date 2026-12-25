// @ts-check
"use client";

import { useEffect, useMemo } from "react";
import { useRouter } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { useAuth } from "@/lib/auth-context";
import ProducerForm from "@/components/admin/ProducerForm";
import { useApi } from "@/lib/use-api";
import BackLink from "@/components/ui/BackLink";
import InlineMessage from "@/components/ui/InlineMessage";
import ExtensionPhotoPicker from "@/components/admin/ExtensionPhotoPicker";
import { toFormPrefill } from "@/lib/extension-import";
import useExtensionImport, { SOURCE_KEY, importNotes } from "@/components/admin/useExtensionImport";
import PageTitle from "@/components/ui/PageTitle";
import { SkeletonForm } from "@/components/Skeleton";

export default function NewProducerPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const t = useTranslations("admin");
  // MEH-4049: details from the «הוסף למהמקור» Chrome extension ride in the
  // #fragment (never sent to the server); read once, then cleared.
  const { imported, photos, logo } = useExtensionImport(!loading && user?.role === "admin");

  useEffect(() => {
    if (!loading && (!user || user.role !== "admin")) router.push("/login");
  }, [user, loading, router]);

  // MEH-3818: the form draws once its category list is in, not before it
  // (ProducerForm reads the same cached key; field CLS p75 1.0, Sentry 25/11).
  const categories = useApi(user?.role === "admin" ? "/categories" : null);
  const prefill = useMemo(() => {
    if (!imported) return null;
    const list = Array.isArray(categories.data) ? categories.data : [];
    return toFormPrefill(imported, { categories: list, notes: importNotes(t, imported.source, "notes_header") });
  }, [imported, categories.data, t]);
  // «נסו שוב» after a failed read keeps the form, and what is typed in it.
  if (loading || !user || (categories.isLoading && !categories.error)) {
    return <SkeletonForm fields={6} label={t("common.loading")} className="max-w-5xl mx-auto px-4 py-12" />;
  }

  return (
    <div className="max-w-5xl mx-auto px-[min(1rem,5vw)] py-8">
      <div className="mb-6">
        <BackLink href="/admin?tab=producers" label={t("common.back")} />
        <PageTitle kind="tool" className="mt-2">{t("producers.new.title")}</PageTitle>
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
