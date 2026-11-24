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
import {
  createKindAction,
  createUnitAction,
  renameUnitAction,
  setKindActiveAction,
  setUnitActiveAction,
  updateKindAction,
} from "@/backend/modules/item-setup/actions";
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

export function ItemSetup({ kinds: kindsProp, units: unitsProp }: Props) {
  const [kinds, setKinds] = useState<KindRow[]>(kindsProp);
  const [units, setUnits] = useState<UnitRow[]>(unitsProp);
  const [tab, setTab] = useState<"KIND" | "UNIT">("KIND");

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

  function openCreateKind() {
    setKindDialog({ open: true, kind: null });
    setName("");
    setFlags({ tracksStock: false, canBuy: false, canSell: false, canBeInBom: false });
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
      }
    });
  }

  const kindColumns: DataTableColumn<KindRow>[] = [
    { key: "name", header: "Type" },
    {
      key: "tracksStock",
      header: "Tracks stock",
      cell: (k) => <Badge variant={k.tracksStock ? "default" : "secondary"}>{k.tracksStock ? "Yes" : "No"}</Badge>,
    },
    {
      key: "canBuy",
      header: "Can buy",
      cell: (k) => <Badge variant={k.canBuy ? "default" : "secondary"}>{k.canBuy ? "Yes" : "No"}</Badge>,
    },
    {
      key: "canSell",
      header: "Can sell",
      cell: (k) => <Badge variant={k.canSell ? "default" : "secondary"}>{k.canSell ? "Yes" : "No"}</Badge>,
    },
    {
      key: "canBeInBom",
      header: "In recipe",
      cell: (k) => <Badge variant={k.canBeInBom ? "default" : "secondary"}>{k.canBeInBom ? "Yes" : "No"}</Badge>,
    },
    {
      key: "isActive",
      header: "Active",
      cell: (k) => <Badge variant={k.isActive ? "default" : "secondary"}>{k.isActive ? "Yes" : "No"}</Badge>,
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
            {k.isActive ? "Hide" : "Show"}
          </Button>
        </div>
      ),
    },
  ];

  const unitColumns: DataTableColumn<UnitRow>[] = [
    { key: "name", header: "Unit" },
    { key: "isActive", header: "Active", cell: (u) => <Badge variant={u.isActive ? "default" : "secondary"}>{u.isActive ? "Yes" : "No"}</Badge> },
    {
      key: "actions",
      header: "Actions",
      cell: (u) => (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => { setUnitDialog({ open: true, unit: u }); setName(u.name); setError(null); }}>
            Edit
          </Button>
          <Button size="sm" variant="outline" onClick={() => toggleUnit(u.id, !u.isActive)}>
            {u.isActive ? "Hide" : "Show"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <Tabs value={tab} onValueChange={(v) => setTab(v as "KIND" | "UNIT")}>
        <TabsList>
          <TabsTrigger value="KIND">Item types</TabsTrigger>
          <TabsTrigger value="UNIT">Units</TabsTrigger>
        </TabsList>

        <TabsContent value="KIND">
          {error && <p className="text-sm text-destructive">{error}</p>}
          {kinds.length === 0 ? (
            <EmptyState title="No item types yet. Add your first item type." />
          ) : (
            <DataTable
              columns={kindColumns}
              data={kinds}
              rowKey={(k) => k.id}
              emptyState={
                <EmptyState title="No item types yet. Add your first item type." />
              }
            />
          )}
          <Button className="mt-3" variant="outline" onClick={openCreateKind}>
            + Add type
          </Button>
        </TabsContent>

        <TabsContent value="UNIT">
          {error && <p className="text-sm text-destructive">{error}</p>}
          {units.length === 0 ? (
            <EmptyState title="No units yet. Add your first unit." />
          ) : (
            <DataTable
              columns={unitColumns}
              data={units}
              rowKey={(u) => u.id}
              emptyState={<EmptyState title="No units yet. Add your first unit." />}
            />
          )}
          <Button className="mt-3" variant="outline" onClick={() => { setUnitDialog({ open: true, unit: null }); setName(""); setError(null); }}>
            + Add unit
          </Button>
        </TabsContent>
      </Tabs>

      <Dialog open={kindDialog.open} onOpenChange={(o) => { if (!o) closeKindDialog(); }}>
        <DialogContent>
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
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : kindDialog.kind ? "Save changes" : "Add type"}
              </Button>
              <Button type="button" variant="outline" onClick={closeKindDialog}>
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={unitDialog.open} onOpenChange={(o) => { if (!o) setUnitDialog({ open: false, unit: null }); }}>
        <DialogContent>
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
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex gap-2">
              <Button type="submit" disabled={pending}>
                {pending ? "Saving…" : unitDialog.unit ? "Save changes" : "Add unit"}
              </Button>
              <Button type="button" variant="outline" onClick={() => { setUnitDialog({ open: false, unit: null }); setName(""); }}>
                Cancel
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
