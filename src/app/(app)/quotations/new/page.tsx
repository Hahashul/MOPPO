import { QuotationForm } from "@/frontend/features/quotations/QuotationForm";
import { indiaToday } from "@/frontend/features/stock/format";

export const metadata = { title: "New quotation" };

export default function NewQuotationPage() {
  return <QuotationForm quotation={null} today={indiaToday()} />;
}
