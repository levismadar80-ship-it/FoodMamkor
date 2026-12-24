// @ts-check
"use client";

/**
 * Producer recipe edit page — MEH-590 chunk 3/4.
 *
 * Loads the recipe via GET /producers/me/recipes/{id} (404 if not own)
 * and renders <RecipeForm mode="edit">. On save, navigates back to the
 * recipes list.
 */

import { useRouter } from "@/i18n/navigation";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import RecipeForm from "@/components/RecipeForm";
import { SkeletonForm } from "@/components/Skeleton";
import DashboardPage from "@/components/ui/DashboardPage";
import EditLoadError from "@/components/producer/EditLoadError";

export default function EditRecipePage() {
  const t = useTranslations("recipes.edit");
  // One home for the sentence: the server's `recipe_not_found` text (MEH-1943).
  const tApi = useTranslations("error.api");
  const router = useRouter();
  const params = useParams();
  const recipeId = params?.id;
  const { user, loading: authLoading } = useAuth();
  const [recipe, setRecipe] = useState(null);
  const [error, setError] = useState(/** @type {any} */ (null));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "producer") {
      router.push("/login");
      return;
    }
    api
      .get(`/producers/me/recipes/${recipeId}`)
      .then((r) => setRecipe(r.data))
      .catch(setError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, authLoading, recipeId, attempt]);

  const retry = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };

  if (authLoading || !user) return null;

  return (
    <DashboardPage template="form" back={{ href: "/producer/dashboard/recipes", label: t("back") }} title={t("heading")}>
      {error ? (
        <EditLoadError error={error} missingText={tApi("recipe_not_found")} onRetry={retry} />
      ) : recipe ? (
        <RecipeForm
          mode="edit"
          initial={recipe}
          onSaved={() => router.push("/producer/dashboard/recipes")}
          onCancel={() => router.push("/producer/dashboard/recipes")}
        />
      ) : (
        <SkeletonForm fields={5} label={t("loading")} className="py-4" />
      )}
    </DashboardPage>
  );
}
