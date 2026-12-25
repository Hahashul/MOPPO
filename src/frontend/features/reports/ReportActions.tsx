"use client";

import { useState } from "react";
import Link from "next/link";
import { DownloadIcon, Loader2Icon, PrinterIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/frontend/components/ui/button";

type Props = {
  /** The report id: the download and print routes are named after it. */
  report: string;
  /** The screen's filters as a query string. */
  query: string;
  /** No rows or a filter the service refused: nothing to export. */
  disabled: boolean;
  /** Off where there is no print view. */
  print?: boolean;
};

const fileName = (res: Response, fallback: string) => /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallback;

/** Export CSV and Print for the filters on screen. */
export function ReportActions({ report, query, disabled, print = true }: Props) {
  const [busy, setBusy] = useState(false);
  const qs = query ? `?${query}` : "";

  async function download() {
    setBusy(true);
    try {
      const res = await fetch(`/reports/export/${report}${qs}`);
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
        toast.error(body?.error?.code === "RETRY" || !body?.error ? "Couldn't prepare the file. Try again." : body.error.message, { duration: 5000 });
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName(res, `${report}.csv`);
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      toast.error("Couldn't prepare the file. Check your connection and try again.", { duration: 5000 });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button variant="outline" disabled={disabled || busy} onClick={download}>
        {busy ? <Loader2Icon className="size-4 animate-spin" aria-hidden="true" /> : <DownloadIcon className="size-4" aria-hidden="true" />}
        {busy ? "Preparing…" : "Export CSV"}
      </Button>
      {!print ? null : disabled ? (
        <Button variant="outline" disabled>
          <PrinterIcon className="size-4" aria-hidden="true" /> Print
        </Button>
      ) : (
        <Button variant="outline" nativeButton={false} render={<Link href={`/reports/print/${report}${qs}`} target="_blank" prefetch={false} />}>
          <PrinterIcon className="size-4" aria-hidden="true" /> Print
        </Button>
      )}
    </>
  );
}
