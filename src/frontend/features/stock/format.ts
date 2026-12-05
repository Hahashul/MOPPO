// Display only: every number here comes from the stock service as text.

const day = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const dayTime = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

/** "5 Dec 2026" in India time, like the service's own messages. */
export const formatDay = (iso: string) => day.format(new Date(iso));

/** "5 Dec 2026, 3:42 pm" in India time. */
export const formatDayTime = (iso: string) => dayTime.format(new Date(iso));

/** A signed quantity with a visible sign: "+5", "−2". */
export const formatSigned = (quantity: string) => (quantity.startsWith("-") ? `−${quantity.slice(1)}` : `+${quantity}`);
