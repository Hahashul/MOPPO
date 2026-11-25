import { destroySession } from "@/backend/auth/session";
import { redirect } from "next/navigation";

export async function POST() {
  await destroySession();
  redirect("/login");
}