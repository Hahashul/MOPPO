import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listFields } from "@/backend/modules/custom-fields/service";
import { ContactForm } from "@/frontend/features/contacts/ContactForm";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { toFieldDefs } from "@/frontend/features/custom-fields/defs";

export const metadata = { title: "Add contact" };

export default async function NewContactPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");

  const fields = await listFields(session.companyId, "CONTACT");
  const defs = toFieldDefs(fields);
  // The bill form links here to add a supplier; the user can still change the type.
  const { type } = await searchParams;

  return (
    <div className="space-y-6">
      <PageHeader title="Add contact" />
      <ContactForm
        mode="create"
        initial={{
          type: type === "SUPPLIER" ? "SUPPLIER" : "CUSTOMER",
          name: "",
          code: "",
          phone: "",
          email: "",
          taxId: "",
          segment: "",
          creditLimit: "0",
          addressLine: "",
          city: "",
          state: "",
          pincode: "",
        }}
        initialCustom={{}}
        customFields={defs}
      />
    </div>
  );
}