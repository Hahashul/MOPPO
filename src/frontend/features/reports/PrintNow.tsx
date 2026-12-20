"use client";

import { PrinterIcon } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";

export function PrintNow() {
  return (
    <Button onClick={() => window.print()}>
      <PrinterIcon className="size-4" aria-hidden="true" /> Print
    </Button>
  );
}
