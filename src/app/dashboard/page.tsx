import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { logoutAction } from "@/backend/modules/auth/actions";

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Dashboard</h1>
        <p className="text-lg text-muted-foreground">Welcome to Moppo. Your business overview will appear here.</p>
      </div>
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
      <div className="flex justify-end">
        <form action={logoutAction}>
          <Button variant="outline">Sign out</Button>
        </form>
      </div>
    </div>
  );
}