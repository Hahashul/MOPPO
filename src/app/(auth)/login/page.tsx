import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { longDay } from "@/frontend/features/company/dates";
import { LoginForm } from "@/frontend/features/auth/LoginForm";

type SearchParams = Promise<{ saved?: string; deleted?: string }>;

export const metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  if (await getSession()) redirect("/dashboard");
  const { saved, deleted } = await searchParams;
  // The address only carries a date, never a company name.
  const until = deleted && !Number.isNaN(Date.parse(deleted)) ? longDay(deleted) : null;
  const notice = until ? `Company deleted. To undo, sign in as an owner by ${until}.` : saved ? "Password saved. Sign in." : null;
  return (
    <>
      <h1 className="mb-8 text-2xl font-semibold text-foreground">Sign in to Moppo ERP</h1>
      {notice && (
        <p role="status" className="mb-5 rounded-lg border bg-muted px-3 py-2 text-sm text-foreground">
          {notice}
        </p>
      )}
      <LoginForm />
    </>
  );
}
