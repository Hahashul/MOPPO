import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { RecipeForm } from "@/frontend/features/production/RecipeForm";

export const metadata = { title: "Add recipe" };

export default async function NewRecipePage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return <RecipeForm recipe={null} canArchive={false} canSetup={session.role !== "STAFF"} />;
}
