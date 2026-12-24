import { RecordName } from "@/frontend/components/moppo/record-name";
import { queryOf } from "@/frontend/features/reports/params";
import { loadContact, ReportPage, reportContext } from "@/frontend/features/reports/ReportPage";

export const metadata = { title: "Statement" };

export default async function StatementRoute({ params, searchParams }: { params: Promise<{ contactId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { contactId } = await params;
  const { session } = await reportContext();
  const contact = await loadContact(session.companyId, contactId);
  return (
    <>
      {contact && <RecordName name={contact.name} />}
      <ReportPage report="statement" path={`/reports/statement/${contactId}`} sp={queryOf(await searchParams)} contactId={contactId} />
    </>
  );
}
