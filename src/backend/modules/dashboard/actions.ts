"use server";

import { callService } from "@/backend/lib/action";
import type { DashboardQuery } from "./schema";
import * as dashboard from "./service";

// Read only, so no page needs refreshing. The view and the dates come from the address; the person from the session.
export async function getDashboardAction(q?: DashboardQuery) {
  return callService("dashboard", (ctx) => dashboard.getDashboard(ctx, q));
}
