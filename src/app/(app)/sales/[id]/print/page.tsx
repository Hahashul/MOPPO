import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getCompanyProfileAction } from "@/backend/modules/company/actions";
import { getSaleAction } from "@/backend/modules/sales/actions";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { invoicePaper } from "@/frontend/features/print/paper";
import { PrintPaper } from "@/frontend/features/print/PrintPaper";
import { indiaToday } from "@/frontend/features/stock/format";

// The page title is the document number, so a saved PDF gets a useful name.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const doc = await getSaleAction(id);
  const number = doc.ok ? doc.data.number : null;
  return { title: number ? { absolute: number } : "Print invoice" };
}

export default async function PrintSalePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [sale, company] = await Promise.all([getSaleAction(id), getCompanyProfileAction()]);
  if (!sale.ok) {
    if (sale.error.code === "NOT_FOUND") notFound();
    throw new Error(sale.error.message);
  }
  // A draft has no number yet; it is printed once issued.
  if (!sale.data.can.print || !sale.data.number) redirect(`/sales/${id}`);

  const { seller } = sale.data;
  const warning = !seller.addressLine && !seller.city && (
    <Alert className="print:hidden">
      <AlertDescription>
        Your address is missing. Add it in{" "}
        {company.ok && company.data.can.edit ? (
          <Link href="/settings/company" className="text-primary underline-offset-4 hover:underline">
            Settings, Company
          </Link>
        ) : (
          "Settings, Company"
        )}
        .
      </AlertDescription>
    </Alert>
  );

  return <PrintPaper paper={invoicePaper(sale.data, indiaToday())} warning={warning} />;
}
