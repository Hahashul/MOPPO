"use client";

import { PrinterIcon } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";

export function PrintButton({ disabled }: { disabled?: boolean }) {
  return (
    <Button disabled={disabled} onClick={() => window.print()}>
      <PrinterIcon className="size-4" /> Print or save as PDF
    </Button>
  );
}
