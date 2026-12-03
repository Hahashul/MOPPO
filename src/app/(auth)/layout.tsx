import { redirect } from "next/navigation";
import { ContactRoundIcon, FactoryIcon, ReceiptIndianRupeeIcon } from "lucide-react";
import { getSession } from "@/backend/auth/session";

const COVERS = [
  { icon: ContactRoundIcon, label: "Contacts and items" },
  { icon: FactoryIcon, label: "Stock and production" },
  { icon: ReceiptIndianRupeeIcon, label: "GST billing and payments" },
];

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (session) redirect("/dashboard");

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      {/* pb-24 keeps the bottom-left corner clear for the Next.js dev button. */}
      <div className="hidden flex-col bg-muted p-10 pb-24 lg:flex">
        <span className="text-lg font-semibold text-foreground">Moppo</span>
        <div className="flex flex-1 items-center">
          <div className="max-w-[420px]">
            <p className="text-2xl font-semibold text-foreground">
              Stock, purchases, production and GST billing in one place.
            </p>
            <ul className="mt-10 flex flex-col gap-5">
              {COVERS.map(({ icon: Icon, label }) => (
                <li key={label} className="flex items-center gap-3 text-sm text-foreground">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border bg-card text-muted-foreground">
                    <Icon className="size-5" aria-hidden="true" />
                  </span>
                  {label}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      <div className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[360px]">
          <span className="mb-8 block text-lg font-semibold text-foreground lg:hidden">Moppo</span>
          {children}
        </div>
      </div>
    </main>
  );
}
