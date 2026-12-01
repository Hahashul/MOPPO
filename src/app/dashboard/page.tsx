import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { PageHeader } from "@/frontend/components/ui/moppo/page-header";

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        caption="Welcome to Moppo. Your business overview will appear here."
      />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card className="shadow-elevation-1">
          <CardHeader>
            <CardTitle className="text-lg">Contacts</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold text-foreground">0</p>
            <p className="text-sm text-muted-foreground">Active contacts</p>
          </CardContent>
        </Card>
        <Card className="shadow-elevation-1">
          <CardHeader>
            <CardTitle className="text-lg">Items</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold text-foreground">0</p>
            <p className="text-sm text-muted-foreground">Active items</p>
          </CardContent>
        </Card>
        <Card className="shadow-elevation-1">
          <CardHeader>
            <CardTitle className="text-lg">Low Stock</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-semibold text-foreground">0</p>
            <p className="text-sm text-muted-foreground">Items need attention</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}