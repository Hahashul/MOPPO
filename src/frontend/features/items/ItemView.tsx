import Link from "next/link";
import type { RecordActivity } from "@/backend/database/audit";
import { deleteItemAction, setItemActiveAction } from "@/backend/modules/items/actions";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { RecordButtons } from "@/frontend/components/moppo/record-actions";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { TextLink } from "@/frontend/components/moppo/text-link";
import { formatDay } from "@/frontend/features/stock/format";
import type { OnOrder } from "@/backend/modules/purchase-orders/schema";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { RecentActivity } from "@/frontend/features/activity/RecentActivity";
import { formatCustomValue, type CustomFieldDef } from "@/frontend/features/custom-fields/defs";
import { formatMoney } from "./format";
import { StockMarker } from "./StockMarker";

type Item = {
  id: string;
  name: string;
  sku: string;
  hsn: string | null;
  kindId: string;
  kind: { tracksStock: boolean };
  unit: string;
  taxRate: { toString(): string };
  salePrice: { toString(): string };
  costPrice: { toString(): string } | null; // null: the person may not see costs
  reorderLevel: { toString(): string };
  onHand: string;
  customFields: unknown;
  isActive: boolean;
};

type Props = {
  item: Item;
  kinds: { id: string; name: string }[];
  fields: CustomFieldDef[];
  activity: RecordActivity[];
  canManage: boolean;
  /** null: the person may not see purchase orders. */
  onOrder: OnOrder | null;
};

export function ItemView({ item, kinds, fields, activity, canManage, onOrder }: Props) {
  const custom = (item.customFields ?? {}) as Record<string, unknown>;
  const kindNames = Object.fromEntries(kinds.map((k) => [k.id, k.name]));
  const kindName = kindNames[item.kindId] ?? null;

  return (
    <div className="space-y-6">
      <RecordName name={item.name} />
      <PageHeader
        title={item.name}
        caption={[kindName, item.sku].filter(Boolean).join(" · ")}
        action={
          <>
            <Button nativeButton={false} render={<Link href={`/items/${item.id}/edit`} />}>
              Edit
            </Button>
            {canManage && (
              <RecordButtons
                id={item.id}
                name={item.name}
                noun="item"
                listHref="/items"
                isActive={item.isActive}
                action={setItemActiveAction}
                deleteAction={deleteItemAction}
              />
            )}
          </>
        }
      />

      {!item.isActive && (
        <Alert>
          <AlertDescription>This item is archived.</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "SKU", value: item.sku },
                  { label: "Type", value: kindName },
                  { label: "Unit", value: item.unit },
                  { label: "HSN", value: item.hsn },
                ]}
              />
            </CardContent>
          </Card>
          {fields.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Custom fields</CardTitle>
              </CardHeader>
              <CardContent>
                <DetailList
                  items={fields.map((f) => ({ label: f.label, value: formatCustomValue(f, custom[f.key]) }))}
                />
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Summary</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Selling price", value: formatMoney(item.salePrice) },
                  ...(item.costPrice === null ? [] : [{ label: "Cost price", value: formatMoney(item.costPrice) }]),
                  { label: "GST rate", value: `${item.taxRate.toString()}%` },
                  {
                    label: "On hand",
                    value: (
                      <>
                        {item.onHand} {item.unit}
                        {item.kind.tracksStock && <StockMarker item={item} className="ml-2" />}
                      </>
                    ),
                  },
                  { label: "Reorder level", value: `${item.reorderLevel.toString()} ${item.unit}` },
                  ...(onOrder && onOrder.orders.length > 0 ? [{ label: "On order", value: `${onOrder.quantity} ${item.unit}` }] : []),
                ]}
              />
              {onOrder && onOrder.orders.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm">
                  {onOrder.orders.map((o) => (
                    <li key={o.id}>
                      <TextLink href={`/purchase-orders/${o.id}`}>{o.number}</TextLink> · {o.left} {item.unit} from {o.supplierName}
                      {o.expectedDate && `, expected ${formatDay(o.expectedDate)}`}
                    </li>
                  ))}
                </ul>
              )}
              {item.kind.tracksStock && (
                <Link href={`/stock/${item.id}`} className="mt-4 inline-block text-sm text-primary underline-offset-4 hover:underline">
                  View stock history →
                </Link>
              )}
            </CardContent>
          </Card>
          <RecentActivity
            entries={activity}
            vocab={{
              noun: "item",
              labels: {
                name: "Name",
                sku: "SKU",
                hsn: "HSN",
                kindId: "Type",
                unit: "Unit",
                taxRate: "GST rate",
                salePrice: "Selling price",
                costPrice: "Cost price",
                reorderLevel: "Reorder level",
              },
              money: ["salePrice", "costPrice"],
              values: { kindId: kindNames },
              suffix: { taxRate: "%" },
              customLabels: Object.fromEntries(fields.map((f) => [f.key, f.label])),
            }}
          />
        </div>
      </div>
    </div>
  );
}
