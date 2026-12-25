import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/frontend/components/ui/sonner";
import { TooltipProvider } from "@/frontend/components/ui/tooltip";
import { ThemeProvider, THEME_COOKIE, type Theme } from "@/frontend/components/moppo/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Moppo ERP", template: "%s · Moppo ERP" },
  description: "Simple ERP for growing businesses",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const saved = (await cookies()).get(THEME_COOKIE)?.value;
  const theme: Theme = saved === "light" || saved === "dark" ? saved : "system";
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased${theme === "dark" ? " dark" : ""}`}
    >
      <body className="min-h-full flex flex-col">
        <ThemeProvider initial={theme}>
          <TooltipProvider>{children}</TooltipProvider>
          {/* The middle of the top bar holds no buttons. */}
          <Toaster position="top-center" offset={{ top: 2 }} />
        </ThemeProvider>
      </body>
    </html>
  );
}