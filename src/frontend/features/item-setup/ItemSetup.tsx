"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { Switch } from "@/frontend/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { DataTable, type DataTableColumn } from "@/frontend/components/moppo/data-table";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { EntityDialog } from "@/frontend/features/settings/EntityDialog";
import { useOptimisticList } from "@/frontend/features/settings/use-optimistic-list";
import {
  createKindAction,
  createUnitAction,
  deleteKindAction,
  deleteUnitAction,
  renameUnitAction,
  setKindActiveAction,
  setUnitActiveAction,
  updateKindAction,
} from "@/backend/modules/item-setup/actions";

type KindRow = {
  id: string;
  name: string;
  tracksStock: boolean;
  canBuy: boolean;
  canSell: boolean;
  canBeInBom: boolean;
  isActive: boolean;
};

type UnitRow = { id: string; name: string; isActive: boolean };

type Tab = "KIND" | "UNIT";
type Flags = Pick<KindRow, "tracksStock" | "canBuy" | "canSell" | "canBeInBom">;

const NO_FLAGS: Flags = { tracksStock: false, canBuy: false, canSell: false, canBeInBom: false };

const FLAG_LABELS: [keyof Flags, string][] = [
  ["tracksStock", "Tracks stock"],
  ["canBuy", "Can be bought"],
  ["canSell", "Can be sold"],
  ["canBeInBom", "Can be in a recipe (BOM)"],
];

function flagBadge(value: boolean) {
  return <Badge variant={value ? "default" : "secondary"}>{value ? "Yes" : "No"}</Badge>;
}

function activeBadge(value: boolean) {
  return <Badge variant={value ? "default" : "secondary"}>{value ? "Active" : "Archived"}</Badge>;
}

export function ItemSetup({ kinds: kindRows, units: unitRows }: { kinds: KindRow[]; units: UnitRow[] }) {
  const kinds = useOptimisticList(kindRows);
  const units = useOptimisticList(unitRows);
  const [tab, setTab] = useState<Tab>("KIND");
  const [dialog, setDialog] = useState<{ open: boolean; tab: Tab; id: string | null }>({
    open: false,
    tab: "KIND",
    id: null,
  });
  const [name, setName] = useState("");
  const [flags, setFlags] = useState<Flags>(NO_FLAGS);
  const [deleting, setDeleting] = useState<{ tab: Tab; id: string; name: string } | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const current = dialog.tab === "KIND" ? kinds : units;

  function openKind(kind: KindRow | null) {
    setName(kind?.name ?? "");
    setFlags(kind ? { tracksStock: kind.tracksStock, canBuy: kind.canBuy, canSell: kind.canSell, canBeInBom: kind.canBeInBom } : NO_FLAGS);
    kinds.setError(null);
    setDialog({ open: true, tab: "KIND", id: kind?.id ?? null });
  }

  function openUnit(unit: UnitRow | null) {
    setName(unit?.name ?? "");
    units.setError(null);
    setDialog({ open: true, tab: "UNIT", id: unit?.id ?? null });
  }

  function closeDialog() {
    setDialog((d) => ({ ...d, open: false }));
    current.setError(null);
  }

  function save() {
    const id = dialog.id;
    const value = name.trim();
    if (dialog.tab === "KIND") {
      const input = { name: value, ...flags };
      kinds.submit(
        () => (id ? updateKindAction(id, input) : createKindAction(input)),
        "Item type saved.",
        closeDialog
      );
    } else {
      units.submit(
        () => (id ? renameUnitAction(id, { name: value }) : createUnitAction({ name: value })),
        id ? "Unit renamed." : "Unit created.",
        closeDialog
      );
    }
  }

  function toggleKind(id: string, isActive: boolean) {
    kinds.change(
      (prev) => prev.map((k) => (k.id === id ? { ...k, isActive } : k)),
      () => setKindActiveAction(id, isActive)
    );
  }

  function toggleUnit(id: string, isActive: boolean) {
    units.change(
      (prev) => prev.map((u) => (u.id === id ? { ...u, isActive } : u)),
      () => setUnitActiveAction(id, isActive)
    );
  }

  // Permanent: the server refuses while any item still uses the type or unit.
  async function confirmDelete() {
    if (!deleting) return;
    const { tab: t, id } = deleting;
    setDeletePending(true);
    if (t === "KIND") await kinds.remove(id, () => deleteKindAction(id), "Item type deleted.");
    else await units.remove(id, () => deleteUnitAction(id), "Unit deleted.");
    setDeletePending(false);
    setDeleting(null);
  }

  function rowActions(t: Tab, row: { id: string; name: string; isActive: boolean }, onEdit: () => void, onToggle: () => void) {
    return (
      <div className="flex gap-2">
        <Button size="sm" variant="outline" onClick={onEdit}>
          Edit
        </Button>
        <Button size="sm" variant="outline" onClick={onToggle}>
          {row.isActive ? "Archive" : "Restore"}
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={`Delete ${row.name}`}
          title={t === "KIND" ? "Delete type" : "Delete unit"}
          className="text-muted-foreground hover:text-destructive"
          onClick={() => setDeleting({ tab: t, id: row.id, name: row.name })}
        >
          <Trash2 className="size-4" />
        </Button>
      </div>
    );
  }

  const kindColumns: DataTableColumn<KindRow>[] = [
    { key: "name", header: "Type" },
    { key: "tracksStock", header: "Tracks stock", cell: (k) => flagBadge(k.tracksStock) },
    { key: "canBuy", header: "Can buy", cell: (k) => flagBadge(k.canBuy) },
    { key: "canSell", header: "Can sell", cell: (k) => flagBadge(k.canSell) },
    { key: "canBeInBom", header: "In recipe", cell: (k) => flagBadge(k.canBeInBom) },
    { key: "isActive", header: "Active", cell: (k) => activeBadge(k.isActive) },
    {
      key: "actions",
      header: "Actions",
      cell: (k) => rowActions("KIND", k, () => openKind(k), () => toggleKind(k.id, !k.isActive)),
    },
  ];

  const unitColumns: DataTableColumn<UnitRow>[] = [
    { key: "name", header: "Unit" },
    { key: "isActive", header: "Active", cell: (u) => activeBadge(u.isActive) },
    {
      key: "actions",
      header: "Actions",
      cell: (u) => rowActions("UNIT", u, () => openUnit(u), () => toggleUnit(u.id, !u.isActive)),
    },
  ];

  return (
    <div className="space-y-6 max-w-[1000px]">
      <PageHeader
        title="Item types and units"
        caption="Item types control what you can buy, sell, keep on the shelf and assemble. Units are how you measure them — pieces, boxes, metres. Renaming a unit updates every item that uses it."
        action={
          <Button
            onClick={() => (tab === "KIND" ? openKind(null) : openUnit(null))}
            className="w-full sm:w-auto"
          >
            {tab === "KIND" ? "+ Add type" : "+ Add unit"}
          </Button>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList>
          <TabsTrigger value="KIND">Item types</TabsTrigger>
          <TabsTrigger value="UNIT">Units</TabsTrigger>
        </TabsList>
        <TabsContent value="KIND" className="space-y-5">
          {kinds.error && !dialog.open && <p className="text-xs text-destructive">{kinds.error}</p>}
          {kinds.list.length === 0 ? (
            <EmptyState title="No item types yet. Add your first item type." />
          ) : (
            <DataTable columns={kindColumns} data={kinds.list} rowKey="id" />
          )}
        </TabsContent>
        <TabsContent value="UNIT" className="space-y-5">
          {units.error && !dialog.open && <p className="text-xs text-destructive">{units.error}</p>}
          {units.list.length === 0 ? (
            <EmptyState title="No units yet. Add your first unit." />
          ) : (
            <DataTable columns={unitColumns} data={units.list} rowKey="id" />
          )}
        </TabsContent>
      </Tabs>

      <EntityDialog
        open={dialog.open}
        title={`${dialog.id ? "Edit" : "Add"} ${dialog.tab === "KIND" ? "item type" : "unit"}`}
        submitLabel={dialog.id ? "Save changes" : dialog.tab === "KIND" ? "Add type" : "Add unit"}
        pending={current.pending}
        error={current.error}
        onClose={closeDialog}
        onSubmit={save}
      >
        <div className="space-y-2">
          <Label htmlFor="setup-name">Name</Label>
          <Input
            id="setup-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={dialog.tab === "KIND" ? 60 : 20}
            autoFocus
            required
            className="h-9"
          />
        </div>
        {dialog.tab === "KIND" && (
          <div className="space-y-3">
            {FLAG_LABELS.map(([key, label]) => (
              <div key={key} className="flex items-center justify-between gap-3">
                <Label htmlFor={`flag-${key}`}>{label}</Label>
                <Switch
                  id={`flag-${key}`}
                  checked={flags[key]}
                  onCheckedChange={(c) => setFlags((f) => ({ ...f, [key]: c === true }))}
                />
              </div>
            ))}
          </div>
        )}
      </EntityDialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && !deletePending && setDeleting(null)}
        title={`Delete the ${deleting?.tab === "UNIT" ? "unit" : "type"} "${deleting?.name ?? ""}"?`}
        description={`This removes the ${
          deleting?.tab === "UNIT" ? "unit" : "item type"
        } for good. One that is still used by an item cannot be deleted — archive it instead.`}
        confirmLabel={deleting?.tab === "UNIT" ? "Delete unit" : "Delete type"}
        pendingLabel="Deleting…"
        pending={deletePending}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
