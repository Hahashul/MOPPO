"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Badge } from "@/frontend/components/ui/badge";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/frontend/components/ui/dialog";
import { Switch } from "@/frontend/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { DataTable, type DataTableColumn } from "@/frontend/components/ui/moppo/data-table";
import { EmptyState } from "@/frontend/components/ui/moppo/empty-state";
import { PageHeader } from "@/frontend/components/ui/moppo/page-header";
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
import { ConfirmDialog } from "@/frontend/components/ui/moppo/confirm-dialog";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import type { KindInput } from "@/backend/modules/item-setup/schema";

type KindRow = {
  id: string;
  name: string;
  tracksStock: boolean;
  canBuy: boolean;
  canSell: boolean;
  canBeInBom: boolean;
  isActive: boolean;
};

type UnitRow = {
  id: string;
  name: string;
  isActive: boolean;
};

type Props = {
  kinds: KindRow[];
  units: UnitRow[];
};

function flagBadge(value: boolean) {
  return <Badge variant={value ? "default" : "secondary"}>{value ? "Yes" : "No"}</Badge>;
}

function activeBadge(value: boolean) {
  return <Badge variant={value ? "default" : "secondary"}>{value ? "Active" : "Archived"}</Badge>;
}

export function ItemSetup({ kinds: kindsProp, units: unitsProp }: Props) {
  const [kinds, setKinds] = useState<KindRow[]>(kindsProp);
  const [units, setUnits] = useState<UnitRow[]>(unitsProp);
  const [tab, setTab] = useState<"KIND" | "UNIT">("KIND");

  // Server props change after router.refresh(); keep the table in step with them.
  const [seen, setSeen] = useState({ kindsProp, unitsProp });
  if (seen.kindsProp !== kindsProp || seen.unitsProp !== unitsProp) {
    setSeen({ kindsProp, unitsProp });
    setKinds(kindsProp);
    setUnits(unitsProp);
  }

  const [kindDialog, setKindDialog] = useState<{ open: boolean; kind: KindRow | null }>({
    open: false,
    kind: null,
  });
  const [unitDialog, setUnitDialog] = useState<{ open: boolean; unit: UnitRow | null }>({
    open: false,
    unit: null,
  });

  const [name, setName] = useState("");
  const [flags, setFlags] = useState({
    tracksStock: false,
    canBuy: false,
    canSell: false,
    canBeInBom: false,
  });

  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const [deleting, setDeleting] = useState<
    { kind: "type"; row: KindRow } | { kind: "unit"; row: UnitRow } | null
  >(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePending, setDeletePending] = useState(false);

  function askDelete(target: { kind: "type"; row: KindRow } | { kind: "unit"; row: UnitRow }) {
    setDeleting(target);
    setDeleteOpen(true);
  }

  async function confirmDelete() {
    if (!deleting) return;
    const target = deleting;
    setDeletePending(true);
    const res =
      target.kind === "type"
        ? await deleteKindAction(target.row.id)
        : await deleteUnitAction(target.row.id);
    setDeletePending(false);
    if ("error" in res) {
      toast.error(res.error);
      setDeleteOpen(false);
      return;
    }
    if (target.kind === "type") {
      setKinds((prev) => prev.filter((k) => k.id !== target.row.id));
    } else {
      setUnits((prev) => prev.filter((u) => u.id !== target.row.id));
    }
    setDeleteOpen(false);
    toast.success(target.kind === "type" ? "Item type deleted." : "Unit deleted.");
    router.refresh();
  }

  function openCreateKind() {
    setKindDialog({ open: true, kind: null });
    setName("");
    setFlags({ tracksStock: false, canBuy: false, canSell: false, canBeInBom: false });
    setError(null);
  }

  function openCreateUnit() {
    setUnitDialog({ open: true, unit: null });
    setName("");
    setError(null);
  }

  function openEditKind(kind: KindRow) {
    setKindDialog({ open: true, kind });
    setName(kind.name);
    setFlags({
      tracksStock: kind.tracksStock,
      canBuy: kind.canBuy,
      canSell: kind.canSell,
      canBeInBom: kind.canBeInBom,
    });
    setError(null);
  }

  function closeKindDialog() {
    setKindDialog({ open: false, kind: null });
    setError(null);
  }

  function saveKind() {
    const input: KindInput = { name: name.trim(), ...flags };
    startTransition(async () => {
      const res = kindDialog.kind
        ? await updateKindAction(kindDialog.kind.id, input)
        : await createKindAction(input);
      if ("error" in res) {
        setError(res.error);
        toast.error(res.error);
      } else {
        setError(null);
        closeKindDialog();
        toast.success("Item type saved.");
        router.refresh();
      }
    });
  }

  function toggleKind(id: string, isActive: boolean) {
    setKinds((prev) => prev.map((k) => (k.id === id ? { ...k, isActive } : k)));
    startTransition(async () => {
      const res = await setKindActiveAction(id, isActive);
      if ("error" in res) {
        setKinds((prev) => prev.map((k) => (k.id === id ? { ...k, isActive: !isActive } : k)));
        setError(res.error);
        toast.error(res.error);
      }
    });
  }

  function toggleUnit(id: string, isActive: boolean) {
    setUnits((prev) => prev.map((u) => (u.id === id ? { ...u, isActive } : u)));
    startTransition(async () => {
      const res = await setUnitActiveAction(id, isActive);
      if ("error" in res) {
        setUnits((prev) => prev.map((u) => (u.id === id ? { ...u, isActive: !isActive } : u)));
        setError(res.error);
        toast.error(res.error);
      }
    });
  }

  function saveUnit() {
    const value = name.trim();
    startTransition(async () => {
      const res = unitDialog.unit
        ? await renameUnitAction(unitDialog.unit.id, { name: value })
        : await createUnitAction({ name: value });
      if ("error" in res) {
        setError(res.error);
        toast.error(res.error);
      } else {
        setError(null);
        setUnitDialog({ open: false, unit: null });
        setName("");
        toast.success(unitDialog.unit ? "Unit renamed." : "Unit created.");
        router.refresh();
      }
    });
  }

  const kindColumns: DataTableColumn<KindRow>[] = [
    { key: "name", header: "Type" },
    {
      key: "tracksStock",
      header: "Tracks stock",
      cell: (k) => flagBadge(k.tracksStock),
    },
    {
      key: "canBuy",
      header: "Can buy",
      cell: (k) => flagBadge(k.canBuy),
    },
    {
      key: "canSell",
      header: "Can sell",
      cell: (k) => flagBadge(k.canSell),
    },
    {
      key: "canBeInBom",
      header: "In recipe",
      cell: (k) => flagBadge(k.canBeInBom),
    },
    {
      key: "isActive",
      header: "Active",
      cell: (k) => activeBadge(k.isActive),
    },
    {
      key: "actions",
      header: "Actions",
      cell: (k) => (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => openEditKind(k)}>
            Edit
          </Button>
          <Button size="sm" variant="outline" onClick={() => toggleKind(k.id, !k.isActive)}>
            {k.isActive ? "Archive" : "Restore"}
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Delete ${k.name}`}
            title="Delete type"
            className="text-muted-foreground hover:text-destructive"
            onClick={() => askDelete({ kind: "type", row: k })}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
    },
  ];

  const unitColumns: DataTableColumn<UnitRow>[] = [
    { key: "name", header: "Unit" },
    { key: "isActive", header: "Active", cell: (u) => activeBadge(u.isActive) },
    {
      key: "actions",
      header: "Actions",
      cell: (u) => (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => { setUnitDialog({ open: true, unit: u }); setName(u.name); setError(null); }}>
            Edit
          </Button>
          <Button size="sm" variant="outline" onClick={() => toggleUnit(u.id, !u.isActive)}>
            {u.isActive ? "Archive" : "Restore"}
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Delete ${u.name}`}
            title="Delete unit"
            className="text-muted-foreground hover:text-destructive"
            onClick={() => askDelete({ kind: "unit", row: u })}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6 max-w-[1000px]">
      <PageHeader
        title="Item types and units"
        caption="Item types control what you can buy, sell, keep on the shelf and assemble. Units are how you measure them — pieces, boxes, metres. Renaming a unit updates every item that uses it."
        action={
          <Button
            onClick={tab === "KIND" ? openCreateKind : openCreateUnit}
            className="w-full sm:w-auto"
          >
            {tab === "KIND" ? "+ Add type" : "+ Add unit"}
          </Button>
        }
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as "KIND" | "UNIT")}>
        <TabsList>
          <TabsTrigger value="KIND">Item types</TabsTrigger>
          <TabsTrigger value="UNIT">Units</TabsTrigger>
        </TabsList>

        <TabsContent value="KIND" className="space-y-5">
          {error && <p className="text-xs text-destructive">{error}</p>}
          {kinds.length === 0 ? (
            <EmptyState title="No item types yet. Add your first item type." />
          ) : (
            <>
              <DataTable
                columns={kindColumns}
                data={kinds}
                rowKey="id"
                emptyState={<EmptyState title="No item types yet. Add your first item type." />}
              />
            </>
          )}
        </TabsContent>

        <TabsContent value="UNIT" className="space-y-5">
          {error && <p className="text-xs text-destructive">{error}</p>}
          {units.length === 0 ? (
            <EmptyState title="No units yet. Add your first unit." />
          ) : (
            <>
              <DataTable
                columns={unitColumns}
                data={units}
                rowKey="id"
                emptyState={<EmptyState title="No units yet. Add your first unit." />}
              />
            </>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={kindDialog.open} onOpenChange={(o) => { if (!o) closeKindDialog(); }}>
        <DialogContent className="shadow-elevation-2 max-w-md">
          <DialogHeader>
            <DialogTitle>{kindDialog.kind ? "Edit item type" : "Add item type"}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveKind();
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="kind-name">Name</Label>
              <Input
                id="kind-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={60}
                autoFocus
                required
                className="h-9"
              />
            </div>
            <div className="space-y-3">
              {(
                [
                  ["tracksStock", "Tracks stock"],
                  ["canBuy", "Can be bought"],
                  ["canSell", "Can be sold"],
                  ["canBeInBom", "Can be in a recipe (BOM)"],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="flex items-center justify-between gap-3">
                  <Label>{label}</Label>
                  <Switch
                    checked={flags[key]}
                    onCheckedChange={(c) => setFlags((f) => ({ ...f, [key]: c === true }))}
                  />
                </div>
              ))}
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button type="submit" disabled={pending} className="w-full sm:w-auto">
                {pending ? "Saving…" : kindDialog.kind ? "Save changes" : "Add type"}
              </Button>
              <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={closeKindDialog}>
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={unitDialog.open} onOpenChange={(o) => { if (!o) setUnitDialog({ open: false, unit: null }); }}>
        <DialogContent className="shadow-elevation-2 max-w-md">
          <DialogHeader>
            <DialogTitle>{unitDialog.unit ? "Edit unit" : "Add unit"}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveUnit();
            }}
            className="space-y-4"
          >
            <div className="space-y-2">
              <Label htmlFor="unit-name">Name</Label>
              <Input
                id="unit-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={20}
                autoFocus
                required
                className="h-9"
              />
            </div>
            {error && <p className="text-xs text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button type="submit" disabled={pending} className="w-full sm:w-auto">
                {pending ? "Saving…" : unitDialog.unit ? "Save changes" : "Add unit"}
              </Button>
              <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => { setUnitDialog({ open: false, unit: null }); setName(""); }}>
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={
          deleting?.kind === "type"
            ? `Delete the type "${deleting.row.name}"?`
            : `Delete the unit "${deleting?.row.name ?? "unit"}"?`
        }
        description={
          deleting?.kind === "type"
            ? "This removes the item type for good. A type that is still used by an item cannot be deleted — archive it instead."
            : "This removes the unit for good. A unit that is still used by an item cannot be deleted — archive it instead."
        }
        confirmLabel={deleting?.kind === "type" ? "Delete type" : "Delete unit"}
        pendingLabel="Deleting…"
        pending={deletePending}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
