import { createHash, timingSafeEqual } from "node:crypto";
import { wipeDueCompanies } from "@/backend/modules/company/wipe";

// Called once a day by Vercel (vercel.json). Vercel sends CRON_SECRET as a bearer token.
// Takes no input: it finds the companies that are due itself.

export const dynamic = "force-dynamic";

const digest = (v: string) => createHash("sha256").update(v).digest();

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) {
    return new Response("Unauthorized", { status: 401 });
  }
  return Response.json(await wipeDueCompanies());
}
