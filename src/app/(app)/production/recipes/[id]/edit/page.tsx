import { notFound, redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getRecipeAction } from "@/backend/modules/production/actions";
import { RecipeForm } from "@/frontend/features/production/RecipeForm";

export const metadata = { title: "Edit recipe" };

export default async function EditRecipePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");
  const recipe = await getRecipeAction(id);
  if (!recipe.ok) {
    if (recipe.error.code === "NOT_FOUND") notFound();
    throw new Error(recipe.error.message);
  }
  return <RecipeForm canSetup={session.role !== "STAFF"} recipe={recipe.data} canArchive={recipe.data.can.deactivate || recipe.data.can.activate} />;
}
