"use client";

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/frontend/components/ui/button";
import { Checkbox } from "@/frontend/components/ui/checkbox";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { PrintButton } from "@/frontend/features/sales/PrintButton";
import type { Paper, Row } from "./paper";
import { WhatsAppShare } from "./WhatsAppShare";

const TH = "border-b border-neutral-300 px-2 py-1.5 text-left text-xs font-semibold";
const TD = "border-b border-neutral-200 px-2 py-1.5 align-top";
const H2 = "text-xs font-semibold text-neutral-600";

/** The print-ready document: always a white page with dark text, whatever the theme. */
export function PrintPaper({ paper, warning, options }: { paper: Paper; warning?: React.ReactNode; options?: React.ReactNode }) {
  const [ticked, setTicked] = useState<string[]>(paper.copies.slice(0, 1));
  const copies = paper.copies.length ? paper.copies.filter((c) => ticked.includes(c)) : [""];

  return (
    <div className="space-y-4">
      <style>{"@page { size: A4 portrait; margin: 12mm; }"}</style>
      <RecordName name={paper.number} />
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button variant="outline" nativeButton={false} render={<Link href={paper.back.href} />}>
          {paper.back.label}
        </Button>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {paper.copies.length > 0 && (
            <fieldset className="flex flex-wrap items-center gap-3 text-sm">
              <legend className="sr-only">Copies</legend>
              <span aria-hidden="true" className="text-muted-foreground">Copies</span>
              {paper.copies.map((c) => (
                <label key={c} className="flex items-center gap-2">
                  <Checkbox checked={ticked.includes(c)} onCheckedChange={(on) => setTicked((t) => (on ? [...t, c] : t.filter((x) => x !== c)))} />
                  {c}
                </label>
              ))}
            </fieldset>
          )}
          {options}
          {paper.whatsapp && <WhatsAppShare href={paper.whatsapp} />}
          <PrintButton disabled={copies.length === 0} />
        </div>
      </div>
      {copies.length === 0 && <p className="text-right text-sm text-muted-foreground print:hidden">Choose a copy.</p>}
      {warning}

      {(copies.length ? copies : [""]).map((copy, i) => (
        <Sheet key={copy} paper={paper} copy={copy} next={i > 0} />
      ))}
    </div>
  );
}

function Money({ rows }: { rows: Row[] }) {
  return rows.map((r) => (
    <div key={r.label} className={r.label === "Total" ? "flex justify-between gap-4 border-t border-neutral-300 pt-1 text-base font-semibold" : "flex justify-between gap-4"}>
      <dt>{r.label}</dt>
      <dd>{r.value}</dd>
    </div>
  ));
}

function Sheet({ paper, copy, next }: { paper: Paper; copy: string; next: boolean }) {
  const s = paper.seller;
  return (
    <article
      aria-label={`${paper.title} ${paper.number}`}
      className={`relative overflow-hidden rounded-lg border border-neutral-300 bg-white p-6 text-sm text-neutral-900 print:overflow-visible print:rounded-none print:border-0 print:p-0 ${next ? "print:break-before-page" : ""}`}
    >
      {paper.cancelled && (
        <p aria-hidden="true" className="pointer-events-none absolute top-1/3 left-1/2 -translate-x-1/2 -rotate-12 text-6xl font-bold tracking-widest text-red-600/25">
          CANCELLED
        </p>
      )}
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-300 pb-4">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold">{s.name}</h1>
          {s.lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
        <div className="max-w-xs text-right">
          <p className="text-base font-semibold">{paper.title}</p>
          {copy && <p className="text-neutral-600">{copy}</p>}
          {paper.cancelled && <p className="font-semibold text-red-700">CANCELLED</p>}
          {paper.facts.map((f) => (
            <p key={f}>{f}</p>
          ))}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-6 py-4">
        {paper.parties.map((p) => (
          <section key={p.heading} className="min-w-0 space-y-1">
            <h2 className={H2}>{p.heading}</h2>
            {p.name && <p className="font-medium">{p.name}</p>}
            {p.lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </section>
        ))}
      </div>
      {paper.notes.length > 0 && (
        <div className="pb-4">
          {paper.notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </div>
      )}

      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full min-w-[40rem] border-collapse tabular-nums print:min-w-0">
          <thead>
            <tr>
              {paper.columns.map((c) => (
                <th key={c.label} className={c.right ? `${TH} text-right` : TH}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paper.rows.map((row) => (
              <tr key={row[0]} className="break-inside-avoid">
                {row.map((cell, i) => (
                  <td key={paper.columns[i].label} className={paper.columns[i].right ? `${TD} text-right` : TD}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Words, totals, bank and signature stay together on one page. */}
      <div className="mt-4 break-inside-avoid space-y-6">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,18rem)] items-start gap-6">
          <p>{paper.words && `Amount in words: ${paper.words}`}</p>
          <div className="space-y-3 tabular-nums">
            <dl className="space-y-1">
              <Money rows={paper.totals} />
            </dl>
            {paper.money.length > 0 && (
              <div className="space-y-1 border-t border-neutral-300 pt-2">
                <dl className="space-y-1">
                  <Money rows={paper.money} />
                </dl>
                <p className="text-xs text-neutral-600">{paper.asOf}</p>
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 items-end gap-6">
          <div>
            {paper.bank.length > 0 && (
              <>
                <h2 className={H2}>Bank details</h2>
                {paper.bank.map((l) => (
                  <p key={l}>{l}</p>
                ))}
              </>
            )}
          </div>
          <div className="ml-auto w-56 text-center">
            <p>For {s.name}</p>
            <p className="mt-12 border-t border-neutral-400 pt-1">Authorised signatory</p>
          </div>
        </div>
      </div>

      {paper.after.map((a) => (
        <p key={a} className="mt-4 whitespace-pre-line">
          {a}
        </p>
      ))}
      {s.footer && <footer className="mt-6 border-t border-neutral-300 pt-3 whitespace-pre-line text-neutral-700">{s.footer}</footer>}
    </article>
  );
}
