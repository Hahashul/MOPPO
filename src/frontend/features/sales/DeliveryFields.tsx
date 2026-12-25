import { GST_STATES } from "@/backend/lib/gstin";
import type { PostalAddress } from "@/backend/modules/sales/schema";
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from "@/frontend/components/ui/combobox";
import { Input } from "@/frontend/components/ui/input";
import { FormField } from "@/frontend/components/moppo/form-field";

// The address keeps the state's name, not its code.
const NAMES = Object.values(GST_STATES).sort((a, b) => a.localeCompare(b));

type Props = {
  value: PostalAddress;
  errors: Record<string, string>;
  onChange: (value: PostalAddress, field: keyof PostalAddress) => void;
};

export function DeliveryFields({ value, errors, onChange }: Props) {
  const text = (field: "line1" | "city" | "pincode", label: string, max: number, wide?: boolean) => {
    const id = `deliveryAddress.${field}`;
    return (
      <FormField label={label} optional id={id} error={errors[id]} wide={wide}>
        <Input id={id} maxLength={max} value={value[field]} onChange={(e) => onChange({ ...value, [field]: e.target.value }, field)} aria-invalid={Boolean(errors[id]) || undefined} className="h-11 sm:h-9" />
      </FormField>
    );
  };

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {text("line1", "Delivery address", 200, true)}
      {text("city", "City", 80)}
      {text("pincode", "PIN code", 12)}
      <FormField label="State" optional id="deliveryAddress.state" error={errors["deliveryAddress.state"]}>
        <Combobox items={NAMES} value={value.state || null} onValueChange={(s: string | null) => onChange({ ...value, state: s ?? "" }, "state")}>
          <ComboboxInput id="deliveryAddress.state" placeholder="Choose a state" className="h-11 w-full sm:h-9" />
          <ComboboxContent>
            <ComboboxEmpty>No state matches.</ComboboxEmpty>
            <ComboboxList>
              {(s: string) => (
                <ComboboxItem key={s} value={s}>
                  {s}
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        </Combobox>
      </FormField>
    </div>
  );
}
