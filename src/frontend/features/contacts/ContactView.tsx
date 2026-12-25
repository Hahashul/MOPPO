import Link from "next/link";
import type { RecordActivity } from "@/backend/database/audit";
import { deleteContactAction, setContactActiveAction } from "@/backend/modules/contacts/actions";
import type { PurchaseList, SupplierSummary } from "@/backend/modules/purchases/schema";
import type { PaymentList } from "@/backend/modules/payments/schema";
import type { SaleList } from "@/backend/modules/sales/schema";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { RecordButtons } from "@/frontend/components/moppo/record-actions";
import { DetailList } from "@/frontend/components/moppo/detail-list";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { RecentActivity } from "@/frontend/features/activity/RecentActivity";
import { formatCustomValue, type CustomFieldDef } from "@/frontend/features/custom-fields/defs";
import type { ContactBalance as Balance, Credit, Direction } from "@/backend/modules/payments/schema";
import { ContactBalance } from "@/frontend/features/payments/ContactBalance";
import { ContactCredits } from "@/frontend/features/payments/ContactCredits";
import { SupplierBills } from "@/frontend/features/purchases/SupplierBills";
import type { OpeningList } from "@/backend/modules/opening/schema";
import { ContactOldBalances } from "@/frontend/features/opening/ContactOldBalances";
import { ContactInvoices, ContactPayments } from "./ContactRecords";
import { ContactSummary } from "./ContactSummary";
import { CONTACT_TYPE_LABELS } from "./labels";

type Contact = {
  id: string;
  type: keyof typeof CONTACT_TYPE_LABELS;
  name: string;
  code: string | null;
  phone: string | null;
  email: string | null;
  taxId: string | null;
  segment: string | null;
  creditLimit: { toString(): string };
  address: unknown;
  customFields: unknown;
  isActive: boolean;
};

type Props = {
  contact: Contact;
  fields: CustomFieldDef[];
  activity: RecordActivity[];
  /** null: the person may not see purchases. */
  purchases: { bills: PurchaseList; summary: SupplierSummary } | null;
  balance: Balance;
  sales: SaleList;
  payments: { direction: "RECEIVED" | "PAID"; list: PaymentList }[];
  canManage: boolean;
  oldBalances: OpeningList;
  credits: (Credit & { side: Direction })[];
};

function formatRupees(value: { toString(): string }) {
  return `₹${Number(value.toString()).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export function ContactView({ contact, fields, activity, purchases, balance, sales, payments, canManage, oldBalances, credits }: Props) {
  const addr = (contact.address ?? {}) as { line1?: string; city?: string; state?: string; pincode?: string };
  const custom = (contact.customFields ?? {}) as Record<string, unknown>;
  const typeLabel = CONTACT_TYPE_LABELS[contact.type];
  // A customer has no bills, unless they were a supplier before.
  const hasBillsSection = purchases !== null && (contact.type !== "CUSTOMER" || purchases.bills.total > 0);

  return (
    <div className="space-y-6">
      <RecordName name={contact.name} />
      <PageHeader
        title={contact.name}
        caption={[typeLabel, contact.code].filter(Boolean).join(" · ")}
        action={
          <>
            <Button nativeButton={false} render={<Link href={`/contacts/${contact.id}/edit`} />}>
              Edit
            </Button>
            {canManage && (
              <Button variant="outline" nativeButton={false} render={<Link href={`/reports/statement/${contact.id}?side=${contact.type === "SUPPLIER" ? "PAYABLE" : "RECEIVABLE"}`} />}>
                Statement
              </Button>
            )}
            {canManage && (
              <RecordButtons
                id={contact.id}
                name={contact.name}
                noun="contact"
                listHref="/contacts"
                isActive={contact.isActive}
                action={setContactActiveAction}
                deleteAction={deleteContactAction}
              />
            )}
          </>
        }
      />

      {!contact.isActive && (
        <Alert>
          <AlertDescription>This contact is archived.</AlertDescription>
        </Alert>
      )}

      {/* Source order is the phone order: Balance, Summary, the details, then activity. */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_auto_1fr]">
        {(contact.type !== "SUPPLIER" || balance.payable) && <ContactBalance className="lg:col-start-2 lg:row-start-1" balance={balance} contactId={contact.id} canOpenStatement={canManage} />}
        <ContactSummary
          className="lg:col-start-2 lg:row-start-2"
          contactId={contact.id}
          bills={hasBillsSection ? { ...purchases.summary, any: purchases.bills.total > 0 } : null}
          canAddBill={contact.isActive && contact.type !== "CUSTOMER"}
          creditLimit={contact.type !== "SUPPLIER" && Number(contact.creditLimit.toString()) > 0 ? formatRupees(contact.creditLimit) : null}
        />
        <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-span-3 lg:row-start-1">
          <Card>
            <CardHeader>
              <CardTitle>Details</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Type", value: typeLabel },
                  { label: "Code", value: contact.code },
                  { label: "Phone", value: contact.phone },
                  { label: "Email", value: contact.email },
                  { label: "GSTIN / Tax ID", value: contact.taxId },
                  { label: "Customer group", value: contact.segment },
                ]}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Address</CardTitle>
            </CardHeader>
            <CardContent>
              <DetailList
                items={[
                  { label: "Street address", value: addr.line1 ?? null, wide: true },
                  { label: "City", value: addr.city ?? null },
                  { label: "State", value: addr.state ?? null },
                  { label: "Pincode", value: addr.pincode ?? null },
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
          {hasBillsSection && <SupplierBills supplierId={contact.id} bills={purchases.bills} />}
          {(contact.type !== "SUPPLIER" || sales.total > 0) && <ContactInvoices contactId={contact.id} sales={sales} />}
          <ContactOldBalances list={oldBalances} addHref={oldBalances.can.add ? `/contacts/old-balances?contact=${contact.id}${contact.type === "SUPPLIER" ? "&direction=PAID" : ""}` : undefined} />
          <ContactCredits
            contactId={contact.id}
            credits={credits}
            canManage={canManage}
            canSetOff={contact.type === "BOTH" && Number(balance.receivable.due) > 0 && Number(balance.payable?.due ?? 0) > 0}
          />
          <ContactPayments contactId={contact.id} lists={payments} />
        </div>

        <div className="lg:col-start-2 lg:row-start-3 lg:self-start">
          <RecentActivity
            entries={activity}
            vocab={{
              noun: "contact",
              labels: {
                type: "Type",
                name: "Name",
                code: "Code",
                phone: "Phone",
                email: "Email",
                taxId: "GSTIN / Tax ID",
                segment: "Customer group",
                creditLimit: "Credit limit",
                "address.line1": "Street address",
                "address.city": "City",
                "address.state": "State",
                "address.pincode": "Pincode",
              },
              money: ["creditLimit"],
              values: { type: CONTACT_TYPE_LABELS },
              customLabels: Object.fromEntries(fields.map((f) => [f.key, f.label])),
            }}
          />
        </div>
      </div>
    </div>
  );
}
