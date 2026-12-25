"use client";

import { useState } from "react";
import { Check, Plus, Ruler, Shapes } from "lucide-react";
import { Button } from "@/frontend/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/frontend/components/ui/collapsible";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { Switch } from "@/frontend/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/frontend/components/ui/tabs";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { EmptyState } from "@/frontend/components/moppo/empty-state";
import { ListToolbar, NoMatches } from "@/frontend/components/moppo/list-filters";
import { DEFAULT_SORT, matchesSearch, sortRows, type SortKey } from "@/frontend/components/moppo/list-sort";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { RowMenu } from "@/frontend/components/moppo/row-menu";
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
  canBeProduced: boolean;
  isActive: boolean;
  createdAt: string;
};

type UnitRow = { id: string; name: string; wholeNumbers: boolean; gstCode: string | null; isActive: boolean; createdAt: string };

type Tab = "KIND" | "UNIT";
type Flags = Pick<KindRow, "tracksStock" | "canBuy" | "canSell" | "canBeInBom" | "canBeProduced">;

const NO_FLAGS: Flags = { tracksStock: false, canBuy: false, canSell: false, canBeInBom: false, canBeProduced: false };

const FLAGS: { key: keyof Flags; column: string; label: string; hint?: string }[] = [
  { key: "tracksStock", column: "Tracks stock", label: "Tracks stock" },
  { key: "canBuy", column: "Can buy", label: "Can be bought" },
  { key: "canSell", column: "Can sell", label: "Can be sold" },
  { key: "canBeInBom", column: "Used in recipes", label: "Can be a part in a recipe" },
  { key: "canBeProduced", column: "Made in recipes", label: "Can be made in production", hint: "Items of this type can be the item a recipe makes." },
];

const nameColumn: RecordColumn<{ name: string }> = { key: "name", header: "Name", primary: true, cell: (r) => r.name };

const kindColumns: RecordColumn<KindRow>[] = [
  nameColumn,
  ...FLAGS.map((f) => ({
    key: f.key,
    header: f.column,
    cell: (k: KindRow) => (k[f.key] ? <Check className="size-4" aria-label="Yes" /> : null),
  })),
];

const unitColumns: RecordColumn<UnitRow>[] = [
  nameColumn,
  { key: "gstCode", header: "GST code", cell: (u) => u.gstCode },
  {
    key: "wholeNumbers",
    header: "Whole numbers only",
    cell: (u) => (u.wholeNumbers ? <Check className="size-4" aria-label="Yes" /> : null),
  },
];

export function ItemSetup({ kinds: kindRows, units: unitRows }: { kinds: KindRow[]; units: UnitRow[] }) {
  const kinds = useOptimisticList(kindRows);
  const units = useOptimisticList(unitRows);
  const [tab, setTab] = useState<Tab>("KIND");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortKey>(DEFAULT_SORT);
  const [dialog, setDialog] = useState<{ open: boolean; tab: Tab; id: string | null }>({
    open: false,
    tab: "KIND",
    id: null,
  });
  const [name, setName] = useState("");
  const [flags, setFlags] = useState<Flags>(NO_FLAGS);
  const [wholeNumbers, setWholeNumbers] = useState(false);
  const [gstCode, setGstCode] = useState("");
  const [deleting, setDeleting] = useState<{ tab: Tab; id: string; name: string } | null>(null);
  const [deletePending, setDeletePending] = useState(false);

  const current = dialog.tab === "KIND" ? kinds : units;

  function openKind(kind: KindRow | null) {
    setName(kind?.name ?? "");
    setFlags(kind ? { tracksStock: kind.tracksStock, canBuy: kind.canBuy, canSell: kind.canSell, canBeInBom: kind.canBeInBom, canBeProduced: kind.canBeProduced } : NO_FLAGS);
    kinds.setError(null);
    setDialog({ open: true, tab: "KIND", id: kind?.id ?? null });
  }

  function openUnit(unit: UnitRow | null) {
    setName(unit?.name ?? "");
    setWholeNumbers(unit?.wholeNumbers ?? false);
    setGstCode(unit?.gstCode ?? "");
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
      // A new unit with no code typed gets the usual one for its name.
      const input = { name: value, wholeNumbers, gstCode: id || gstCode ? gstCode : undefined };
      units.submit(
        () => (id ? renameUnitAction(id, input) : createUnitAction(input)),
        id ? "Unit saved." : "Unit created.",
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

  function menu(t: Tab, row: { id: string; name: string; isActive: boolean }, onEdit: () => void, onToggle: () => void) {
    return (
      <RowMenu
        label={`Actions for ${row.name}`}
        items={[
          { label: "Edit", onSelect: onEdit },
          { label: row.isActive ? "Archive" : "Restore", onSelect: onToggle },
          { label: "Delete", destructive: true, onSelect: () => setDeleting({ tab: t, id: row.id, name: row.name }) },
        ]}
      />
    );
  }

  const kindMenu = (k: KindRow) => menu("KIND", k, () => openKind(k), () => toggleKind(k.id, !k.isActive));
  const unitMenu = (u: UnitRow) => menu("UNIT", u, () => openUnit(u), () => toggleUnit(u.id, !u.isActive));

  const shownKinds = sortRows(kinds.list.filter((k) => matchesSearch(k.name, search)), sort);
  const shownUnits = sortRows(units.list.filter((u) => matchesSearch(u.name, search)), sort);
  const activeKinds = shownKinds.filter((k) => k.isActive);
  const archivedKinds = shownKinds.filter((k) => !k.isActive);
  const activeUnits = shownUnits.filter((u) => u.isActive);
  const archivedUnits = shownUnits.filter((u) => !u.isActive);
  const hasRows = (tab === "KIND" ? kinds : units).list.some((r) => r.isActive);
  const tabCount = tab === "KIND" ? activeKinds.length : activeUnits.length;
  const noMatches = search.trim() ? <NoMatches search={search} onClear={() => setSearch("")} /> : null;

  const addButton = (
    <Button onClick={() => (tab === "KIND" ? openKind(null) : openUnit(null))}>
      <Plus className="size-4" /> {tab === "KIND" ? "Add type" : "Add unit"}
    </Button>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Item types and units"
        caption="Item types control what you can buy, sell, keep on the shelf and assemble. Units are how you measure them. Renaming a unit updates every item that uses it."
        action={hasRows ? addButton : undefined}
      />
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v as Tab);
          setSearch("");
        }}
      >
        <TabsList>
          <TabsTrigger value="KIND">Item types</TabsTrigger>
          <TabsTrigger value="UNIT">Units</TabsTrigger>
        </TabsList>
        <div className="mt-4">
          <ListToolbar
            search={search}
            onSearch={setSearch}
            searchLabel={tab === "KIND" ? "Search item types" : "Search units"}
            sort={sort}
            onSort={setSort}
            count={tab === "KIND" ? `${tabCount} ${tabCount === 1 ? "type" : "types"}` : `${tabCount} ${tabCount === 1 ? "unit" : "units"}`}
          />
        </div>
        <TabsContent value="KIND" className="space-y-4">
          {kinds.error && !dialog.open && <p className="text-xs text-destructive">{kinds.error}</p>}
          <RecordTable
            columns={kindColumns}
            rows={activeKinds}
            getKey={(k) => k.id}
            onRowClick={openKind}
            menu={kindMenu}
            empty={noMatches ?? <EmptyState icon={Shapes} title="No item types yet" description="Add your first item type." action={addButton} />}
          />
          {archivedKinds.length > 0 && (
            <Collapsible>
              <CollapsibleTrigger className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
                Archived types ({archivedKinds.length})
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-3">
                <RecordTable columns={kindColumns} rows={archivedKinds} getKey={(k) => k.id} onRowClick={openKind} menu={kindMenu} />
              </CollapsibleContent>
            </Collapsible>
          )}
        </TabsContent>
        <TabsContent value="UNIT" className="space-y-4">
          {units.error && !dialog.open && <p className="text-xs text-destructive">{units.error}</p>}
          <RecordTable
            columns={unitColumns}
            rows={activeUnits}
            getKey={(u) => u.id}
            onRowClick={openUnit}
            menu={unitMenu}
            empty={noMatches ?? <EmptyState icon={Ruler} title="No units yet" description="Add your first unit." action={addButton} />}
          />
          {archivedUnits.length > 0 && (
            <Collapsible>
              <CollapsibleTrigger className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
                Archived units ({archivedUnits.length})
              </CollapsibleTrigger>
              <CollapsibleContent className="mt-3">
                <RecordTable columns={unitColumns} rows={archivedUnits} getKey={(u) => u.id} onRowClick={openUnit} menu={unitMenu} />
              </CollapsibleContent>
            </Collapsible>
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
            {FLAGS.map((f) => (
              <div key={f.key} className="flex items-center justify-between gap-3">
                <div className="space-y-1">
                  <Label htmlFor={`flag-${f.key}`}>{f.label}</Label>
                  {f.hint && (
                    <p id={`flag-${f.key}-hint`} className="text-xs text-muted-foreground">
                      {f.hint}
                    </p>
                  )}
                </div>
                <Switch
                  id={`flag-${f.key}`}
                  aria-describedby={f.hint ? `flag-${f.key}-hint` : undefined}
                  checked={flags[f.key]}
                  onCheckedChange={(c) => setFlags((prev) => ({ ...prev, [f.key]: c === true }))}
                />
              </div>
            ))}
          </div>
        )}
        {dialog.tab === "UNIT" && (
          <div className="space-y-2">
            <Label htmlFor="unit-gst">GST unit code</Label>
            <Input id="unit-gst" value={gstCode} onChange={(e) => setGstCode(e.target.value.toUpperCase().replace(/\s/g, ""))} maxLength={3} autoComplete="off" aria-describedby="unit-gst-hint" className="h-9 max-w-32 font-mono" />
            <p id="unit-gst-hint" className="text-xs text-muted-foreground">
              3 letters used in GST reports, like NOS. Optional.
            </p>
          </div>
        )}
        {dialog.tab === "UNIT" && (
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-1">
              <Label htmlFor="unit-whole">Whole numbers only</Label>
              <p id="unit-whole-hint" className="text-xs text-muted-foreground">
                For things you count, like pieces or boxes.
              </p>
            </div>
            <Switch
              id="unit-whole"
              aria-describedby="unit-whole-hint"
              checked={wholeNumbers}
              onCheckedChange={(c) => setWholeNumbers(c === true)}
            />
          </div>
        )}
      </EntityDialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && !deletePending && setDeleting(null)}
        title={`Delete ${deleting?.name ?? ""}?`}
        description={`This removes the ${
          deleting?.tab === "UNIT" ? "unit" : "item type"
        } for good. One that is still used by an item cannot be deleted; archive it instead.`}
        confirmLabel={deleting?.tab === "UNIT" ? "Delete unit" : "Delete type"}
        pendingLabel="Deleting…"
        pending={deletePending}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
