import type { ReactNode } from "react";
import { Label } from "@/frontend/components/ui/label";

interface FormFieldProps {
  label: string;
  required?: boolean;
  error?: string;
  id?: string;
  children: ReactNode;
}

function FormField({ label, required = false, error, id, children }: FormFieldProps) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>
        {label}
        {required ? <span className="text-destructive">*</span> : null}
      </Label>
      {children}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

export { FormField }
