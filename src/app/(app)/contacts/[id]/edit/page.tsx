import { notFound, redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getContact } from "@/backend/modules/contacts/service";
import { listFields } from "@/backend/modules/custom-fields/service";
import { ContactForm } from "@/frontend/features/contacts/ContactForm";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { initialCustomValues, toFieldDefs } from "@/frontend/features/custom-fields/defs";

export const metadata = { title: "Edit contact" };

export default async function EditContactPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");

  const [contact, fields] = await Promise.all([
    getContact(session.companyId, id),
    listFields(session.companyId, "CONTACT"),
  ]);
  if (!contact) notFound();

  const defs = toFieldDefs(fields);

  const initialCustom = initialCustomValues(defs, contact.customFields);

  const addr = (contact.address ?? {}) as {
    line1?: string;
    city?: string;
    state?: string;
    pincode?: string;
  };

  return (
    <div className="space-y-6">
      <RecordName name={contact.name} />
      <PageHeader title={`Edit ${contact.name}`} />
      <ContactForm
        mode="edit"
        contactId={contact.id}
        initial={{
          type: contact.type,
          name: contact.name,
          code: contact.code ?? "",
          phone: contact.phone ?? "",
          email: contact.email ?? "",
          taxId: contact.taxId ?? "",
          segment: contact.segment ?? "",
          creditLimit: String(contact.creditLimit),
          addressLine: addr.line1 ?? "",
          city: addr.city ?? "",
          state: addr.state ?? "",
          pincode: addr.pincode ?? "",
        }}
        initialCustom={initialCustom}
        customFields={defs}
      />
    </div>
  );
}
