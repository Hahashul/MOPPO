"use client";

import type { Role } from "@prisma/client";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/frontend/components/ui/select";
import { ROLE_LABELS, ROLES } from "./labels";

export function RoleSelect({ id, value, onChange }: { id: string; value: Role; onChange: (role: Role) => void }) {
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v as Role)}>
      <SelectTrigger id={id} className="w-full data-[size=default]:h-9">
        <SelectValue>{(v: Role) => ROLE_LABELS[v]}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {ROLES.map((r) => (
          <SelectItem key={r.value} value={r.value}>
            <span className="flex flex-col whitespace-normal">
              {r.label}
              <span className="text-xs text-muted-foreground">{r.can}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
