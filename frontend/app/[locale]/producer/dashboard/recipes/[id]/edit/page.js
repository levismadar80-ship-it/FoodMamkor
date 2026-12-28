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
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useOwnerItem } from "@/lib/use-owner-item";
import OwnerItemState from "@/components/dashboard/OwnerItemState";
import RecipeForm from "@/components/RecipeForm";
import DashboardPage from "@/components/ui/DashboardPage";

export default function EditRecipePage() {
  const t = useTranslations("recipes.edit");
  // One home for the sentence: the server's `recipe_not_found` text (MEH-1943).
  const tApi = useTranslations("error.api");
  const router = useRouter();
  const params = useParams();
  const recipeId = params?.id;
  const { allowed, item: recipe, problem, retry } = useOwnerItem(`/producers/me/recipes/${recipeId}`);

  if (!allowed) return null;

  return (
    <DashboardPage template="form" back={{ href: "/producer/dashboard/recipes", label: t("back") }} title={t("heading")}>
      {recipe ? (
        <RecipeForm
          mode="edit"
          initial={recipe}
          onSaved={() => router.push("/producer/dashboard/recipes")}
          onCancel={() => router.push("/producer/dashboard/recipes")}
        />
      ) : (
        <OwnerItemState problem={problem} onRetry={retry} missingText={tApi("recipe_not_found")} loadingText={t("loading")} />
      )}
    </DashboardPage>
  );
}
