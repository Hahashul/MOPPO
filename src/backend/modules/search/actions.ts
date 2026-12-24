"use server";

import { callService } from "@/backend/lib/action";
import * as service from "./service";

// Read only, so no page needs refreshing. The company and the person come from the session.
export async function searchAction(q: string) {
  return callService("search", (ctx) => service.search(ctx, q));
}
