import type { RecordActivity } from "@/backend/database/audit";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { describeActivity, type ActivityVocabulary } from "./describe";

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 31536000],
  ["month", 2592000],
  ["day", 86400],
  ["hour", 3600],
  ["minute", 60],
];

export function ago(date: Date, now: number) {
  const seconds = Math.round((date.getTime() - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat("en-IN", { numeric: "auto" });
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.round(seconds / size), unit);
  }
  return "just now";
}

export function RecentActivity({
  entries,
  vocab,
}: {
  entries: RecordActivity[];
  vocab: ActivityVocabulary;
}) {
  // Server component: rendered once per request, so the clock read is stable.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
      </CardHeader>
      <CardContent>
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">No changes yet.</p>
        ) : (
          <ol className="space-y-4">
            {entries.map((e) => (
              <li key={e.id} className="space-y-1">
                {describeActivity(e, vocab).map((line) => (
                  <p key={line} className="text-sm text-foreground">
                    {line}
                  </p>
                ))}
                <p className="text-xs text-muted-foreground">
                  {[e.userName, ago(e.createdAt, now)].filter(Boolean).join(" · ")}
                </p>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
