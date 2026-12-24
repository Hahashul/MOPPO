// What each chart colour means, on the dashboard and in Reports. The values are in globals.css.
const ORDER = ["sales", "collected", "customers", "stock"] as const;
export type ChartMeaning = (typeof ORDER)[number];

/** The colour of the nth series from that meaning on, going round the four. */
export const chartColor = (first: ChartMeaning, n = 0) => `var(--chart-${((ORDER.indexOf(first) + n) % ORDER.length) + 1})`;
