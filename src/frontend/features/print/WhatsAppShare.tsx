import { Button } from "@/frontend/components/ui/button";

/** Opens WhatsApp in a new tab with the message typed in; the PDF is attached by hand. */
export function WhatsAppShare({ href }: { href: string }) {
  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      <span className="text-xs text-muted-foreground">Save the PDF first, then attach it in WhatsApp.</span>
      <Button variant="outline" nativeButton={false} render={<a href={href} target="_blank" rel="noopener noreferrer" />}>
        Share on WhatsApp
      </Button>
    </span>
  );
}
