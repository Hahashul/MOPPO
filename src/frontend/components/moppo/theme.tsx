"use client";

import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { ThemeProvider as NextThemes, useTheme } from "next-themes";

export const THEME_COOKIE = "moppo_theme";
export type Theme = "light" | "dark" | "system";

/** Sets the theme class before first paint. The server passes the cookie value as the default. */
export function ThemeProvider({ initial, children }: { initial: Theme; children: React.ReactNode }) {
  return (
    <NextThemes attribute="class" defaultTheme={initial} enableSystem disableTransitionOnChange storageKey={THEME_COOKIE}>
      {children}
    </NextThemes>
  );
}

const options = [
  { value: "light", label: "Light", Icon: SunIcon },
  { value: "dark", label: "Dark", Icon: MoonIcon },
  { value: "system", label: "System", Icon: MonitorIcon },
] as const;

function rememberTheme(value: Theme) {
  document.cookie = `${THEME_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
}

/** "Theme" row for the account menu: one click applies it, the menu stays open. Kept in a cookie, one year, per browser. */
export function ThemeMenu() {
  const { theme = "system", setTheme } = useTheme();
  function choose(value: Theme) {
    rememberTheme(value);
    setTheme(value);
  }
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const next = options[(options.findIndex((o) => o.value === theme) + step + options.length) % options.length];
    choose(next.value);
    e.currentTarget.querySelector<HTMLElement>(`[data-value="${next.value}"]`)?.focus();
  }
  return (
    <div className="px-2 py-1.5">
      <p id="theme-label" className="mb-1.5 text-label font-medium text-muted-foreground">
        Theme
      </p>
      <div role="radiogroup" aria-labelledby="theme-label" onKeyDown={onKeyDown} className="grid grid-cols-3 gap-0.5 rounded-lg bg-muted p-0.5">
        {options.map(({ value, label, Icon }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={theme === value}
            data-value={value}
            tabIndex={theme === value ? 0 : -1}
            onClick={() => choose(value)}
            className="flex h-8 items-center justify-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-card aria-checked:font-medium aria-checked:text-foreground aria-checked:shadow-[0_0_0_1px_var(--border)]"
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>
    </div>
  );
}
