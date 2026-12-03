export type CustomFieldType = "TEXT" | "NUMBER" | "DATE" | "SELECT" | "BOOLEAN";

export type CustomFieldDef = {
  key: string;
  label: string;
  type: CustomFieldType;
  options: string[];
  isRequired: boolean;
  showInList: boolean;
};

export type CustomValues = Record<string, string | boolean>;

type FieldDefinitionRow = {
  key: string;
  label: string;
  type: CustomFieldType;
  options: unknown;
  isRequired: boolean;
  showInList: boolean;
};

/** Maps stored definitions to the plain shape the forms and lists render. */
export function toFieldDefs(fields: FieldDefinitionRow[]): CustomFieldDef[] {
  return fields.map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    options: Array.isArray(f.options) ? (f.options as string[]) : [],
    isRequired: f.isRequired,
    showInList: f.showInList,
  }));
}

/** Form state for a record's saved custom values: booleans stay booleans, the rest become text. */
export function initialCustomValues(defs: CustomFieldDef[], saved: unknown): CustomValues {
  const values = (saved ?? {}) as Record<string, unknown>;
  const out: CustomValues = {};
  for (const f of defs) {
    const raw = values[f.key];
    out[f.key] =
      f.type === "BOOLEAN" ? raw === true : raw === undefined || raw === null ? "" : String(raw);
  }
  return out;
}

/** Display text for a saved custom value in lists and view pages; null means empty. */
export function formatCustomValue(def: CustomFieldDef, raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (def.type === "BOOLEAN") return raw === true ? "Yes" : "No";
  return String(raw);
}
