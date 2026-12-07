import type { ReactNode } from "react";
import { cn } from "cn";
import { Label } from "@/frontend/components/ui/label";

interface FormFieldProps {
  label: string;
  required?: boolean;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  id?: string;
  wide?: boolean;
  children: ReactNode;
}

function FormField({ label, required = false, optional = false, hint, error, id, wide, children }: FormFieldProps) {
  return (
    <div className={cn("flex flex-col gap-2", wide && "sm:col-span-2")}>
      <Label htmlFor={id}>
        {label}
        {required ? (
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        ) : null}
        {optional ? <span className="text-xs font-normal text-muted-foreground">(optional)</span> : null}
      </Label>
      {children}
      {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p id={id ? `${id}-error` : undefined} className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export { FormField }
