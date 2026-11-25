"use client";

import * as React from "react";
import * as Slot from "@radix-ui/react-slot";
import { cn } from "cn";

const Form = React.forwardRef<HTMLFormElement, React.ComponentPropsWithoutRef<"form">>(
  ({ className, ...props }, ref) => {
    return (
      <form ref={ref} className={cn("", className)} {...props} />
    );
  }
);
Form.displayName = "Form";

type FormFieldContextValue = {
  name: string;
};

const FormFieldContext = React.createContext<FormFieldContextValue | null>(null);

const FormField = <TFieldName extends string>({
  name,
  children,
}: {
  name: TFieldName;
  children: (field: { name: TFieldName; onChange: (value: string) => void; value: string }) => React.ReactNode;
}) => {
  return (
    <FormFieldContext.Provider value={{ name }}>
      {children({ name, onChange: () => {}, value: "" })}
    </FormFieldContext.Provider>
  );
};

const FormItem = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<"div">
>(({ className, ...props }, ref) => {
  return (
    <div ref={ref} className={cn("space-y-2", className)} {...props} />
  );
});
FormItem.displayName = "FormItem";

const FormLabel = React.forwardRef<
  HTMLLabelElement,
  React.ComponentPropsWithoutRef<"label">
>(({ className, ...props }, ref) => {
  return (
    <label
      ref={ref}
      className={cn("text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70", className)}
      {...props}
    />
  );
});
FormLabel.displayName = "FormLabel";

const FormControl = React.forwardRef<
  React.ElementRef<"div">,
  React.ComponentPropsWithoutRef<"div">
>(({ className, ...props }, ref) => {
  return (
    <div ref={ref} className={cn("", className)} {...props} />
  );
});
FormControl.displayName = "FormControl";

const FormMessage = React.forwardRef<
  HTMLParagraphElement,
  React.ComponentPropsWithoutRef<"p">
>(({ className, children, ...props }, ref) => {
  return (
    <p
      ref={ref}
      className={cn("text-sm font-medium text-destructive", className)}
      {...props}
    >
      {children}
    </p>
  );
});
FormMessage.displayName = "FormMessage";

export { Form, FormField, FormItem, FormLabel, FormControl, FormMessage };