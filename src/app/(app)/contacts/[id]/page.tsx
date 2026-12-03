import { notFound, redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listRecordActivity } from "@/backend/database/audit";
import { getContact } from "@/backend/modules/contacts/service";
import { listFields } from "@/backend/modules/custom-fields/service";
import { ContactView } from "@/frontend/features/contacts/ContactView";
import { toFieldDefs } from "@/frontend/features/custom-fields/defs";

export default async function ContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");

  const [contact, fields, activity] = await Promise.all([
    getContact(session.companyId, id),
    listFields(session.companyId, "CONTACT"),
    listRecordActivity(session.companyId, "Contact", id),
  ]);
  if (!contact) notFound();

  return (
    <ContactView
      contact={contact}
      fields={toFieldDefs(fields)}
      activity={activity}
      canArchive={session.role !== "STAFF"}
    />
  );
}
