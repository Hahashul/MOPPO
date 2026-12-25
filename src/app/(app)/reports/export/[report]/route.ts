import { sessionCtx } from "@/backend/lib/action";
import { csvStream } from "@/backend/modules/reports/csv";
import { GST_PARTS, REPORT_IDS, type GstPart, type ReportId } from "@/backend/modules/reports/schema";
import { exportReport } from "@/backend/modules/reports/service";
import { queryOf, toInput } from "@/frontend/features/reports/params";

// The CSV download: the whole filtered report, streamed (the contract: a stream cannot cross a server action).

const fail = (status: number, code: string, message: string) => Response.json({ error: { code, message } }, { status });

export async function GET(request: Request, { params }: { params: Promise<{ report: string }> }) {
  const { report } = await params;
  const gstPart = GST_PARTS.includes(report as GstPart); // one month of the accountant's page
  if (!gstPart && !REPORT_IDS.includes(report as ReportId)) return fail(404, "NOT_FOUND", "This report doesn't exist.");
  const ctx = await sessionCtx().catch(() => null);
  if (!ctx) return fail(401, "FORBIDDEN", "Sign in again to download this report.");

  const sp = queryOf(Object.fromEntries(new URL(request.url).searchParams));
  const res = await exportReport(ctx, { report, ...(gstPart ? (sp.month ? { month: sp.month } : {}) : toInput(report as ReportId, sp)) }).catch(() => null);
  if (!res) return fail(500, "RETRY", "We couldn't load the report. Try again.");
  if (!res.ok) {
    const status = res.error.code === "FORBIDDEN" ? 403 : res.error.code === "RATE_LIMITED" ? 429 : res.error.code === "RETRY" ? 500 : 400;
    return fail(status, res.error.code, res.error.message);
  }

  const lines = csvStream(res.data.rows);
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await lines.next();
        if (next.done) controller.close();
        else controller.enqueue(encoder.encode(next.value));
      } catch {
        controller.error(new Error("The file could not be finished."));
      }
    },
    cancel: () => void lines.return(undefined),
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${res.data.filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
