"use client";

import { MonitorIcon, MoonIcon, PaletteIcon, SunIcon } from "lucide-react";
import { ThemeProvider as NextThemes, useTheme } from "next-themes";
import {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@/frontend/components/ui/dropdown-menu";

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

/** "Theme" item for the account menu. The choice is kept in a cookie, one year, per browser. */
export function ThemeMenu() {
  const { theme = "system", setTheme } = useTheme();
  function choose(value: string) {
    document.cookie = `${THEME_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
    setTheme(value);
  }
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <PaletteIcon /> Theme
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup value={theme} onValueChange={choose}>
          {options.map(({ value, label, Icon }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <Icon /> {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
