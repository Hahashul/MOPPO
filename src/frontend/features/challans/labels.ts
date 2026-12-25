import type { ChallanPurpose } from "@/backend/modules/challans/schema";

export const PURPOSE_LABEL: Record<ChallanPurpose, string> = {
  JOB_WORK: "Job work",
  SAMPLE: "Sample",
  ON_APPROVAL: "On approval",
  SUPPLIER_RETURN: "Return to supplier",
  INVOICE_LATER: "Invoice later",
};
