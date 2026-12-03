import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { DetailList, type Detail } from "@/frontend/components/moppo/detail-list";

/** One titled card of form fields in a two-column grid. */
export function FormSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-x-6 gap-y-5 sm:grid-cols-2">{children}</CardContent>
    </Card>
  );
}

/** Form page grid: field cards on the left, a sticky summary echoing the record on the right. */
export function FormLayout({ summary, children }: { summary: Detail[]; children: ReactNode }) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-6">{children}</div>
      <div>
        <Card className="lg:sticky lg:top-20">
          <CardHeader>
            <CardTitle>Summary</CardTitle>
          </CardHeader>
          <CardContent>
            <DetailList items={summary} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
