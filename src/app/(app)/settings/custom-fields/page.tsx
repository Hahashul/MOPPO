import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getFieldSorts, listAllFields } from "@/backend/modules/custom-fields/service";
import {
  CustomFieldsManager,
  type FieldRow,
} from "@/frontend/features/custom-fields/CustomFieldsManager";

export const metadata = { title: "Custom fields" };

export default async function CustomFieldsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role === "STAFF") redirect("/dashboard");

  const [raw, sorts] = await Promise.all([listAllFields(session.companyId), getFieldSorts(session.companyId)]);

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

  return <CustomFieldsManager fields={fields} sorts={sorts} />;
}
