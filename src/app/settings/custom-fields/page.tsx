import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listAllFields } from "@/backend/modules/custom-fields/service";
import {
  CustomFieldsManager,
  type FieldRow,
} from "@/frontend/features/custom-fields/CustomFieldsManager";
import { PageHeader } from "@/frontend/components/ui/moppo/page-header";

export default async function CustomFieldsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role === "STAFF") redirect("/dashboard");

  const raw = await listAllFields(session.companyId);

  const fields: FieldRow[] = raw.map((f) => ({
    id: f.id,
    entity: f.entity,
    key: f.key,
    label: f.label,
    type: f.type,
    options: Array.isArray(f.options) ? (f.options as string[]) : [],
    isRequired: f.isRequired,
    showInList: f.showInList,
    isActive: f.isActive,
  }));

  return (
    <div className="space-y-6 max-w-[900px]">
      <PageHeader
        title="Custom fields"
        caption="Add your own boxes to contact and item forms. Hide a field to keep its saved data, or delete it to remove the field and its values for good."
      />
      <CustomFieldsManager fields={fields} />
    </div>
  );
}