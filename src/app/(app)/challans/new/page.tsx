import { ChallanForm } from "@/frontend/features/challans/ChallanForm";
import { indiaToday } from "@/frontend/features/stock/format";

export const metadata = { title: "New delivery challan" };

export default function NewChallanPage() {
  return <ChallanForm challan={null} today={indiaToday()} />;
}
