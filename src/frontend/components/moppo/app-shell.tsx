"use client";

import Link from "next/link";
import type { Role } from "@prisma/client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Sidebar,
  SidebarProvider,
  SidebarInset,
  SidebarContent,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarTrigger,
  useSidebar,
} from "@/frontend/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/frontend/components/ui/dropdown-menu";
import {
  Button,
} from "@/frontend/components/ui/button";
import { ThemeMenu } from "@/frontend/components/moppo/theme";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/frontend/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/frontend/components/ui/tooltip";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/frontend/components/ui/breadcrumb";
import { GlobalSearch } from "@/frontend/components/moppo/global-search";
import { listUrl, rememberList } from "@/frontend/components/moppo/last-list";
import {
  Avatar,
  AvatarFallback,
} from "@/frontend/components/ui/avatar";
import { cn } from "cn";
import { ChevronDownIcon, ChevronRightIcon, HouseIcon, LogOutIcon, SettingsIcon, UserIcon } from "lucide-react";
import { logoutAction } from "@/backend/modules/auth/actions";
import { RecordNameProvider, useRecordName } from "@/frontend/components/moppo/record-name";
import { NAV, NAV_GROUPS_COOKIE, navFor, type NavGroup, type NavLink } from "@/frontend/components/moppo/nav";

// Full width: 18px icons. Icon rail (collapsed): 20px icons in a 44px button.
const NAV_BUTTON =
  "gap-3 [&_svg]:size-[18px] group-data-[collapsible=icon]:size-11! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0! group-data-[collapsible=icon]:[&_svg]:size-5";
const NAV_ACTIVE =
  "data-active:bg-muted data-active:text-foreground data-active:[&_svg]:text-primary " +
  "data-active:before:absolute data-active:before:inset-y-1.5 data-active:before:left-0 data-active:before:w-0.5 data-active:before:rounded-full data-active:before:bg-primary";
const NAV_LABEL = "group-data-[collapsible=icon]:hidden";
// Sub rows end where top rows end, so long labels fit on one line at 256px.
const NAV_SUB = "relative h-8 text-left";
// Unbuilt pages: focusable (aria-disabled, not disabled) so the tooltip also works by keyboard.
const NAV_SOON =
  "cursor-not-allowed text-muted-foreground aria-disabled:pointer-events-auto hover:bg-transparent hover:text-muted-foreground active:bg-transparent active:text-muted-foreground";

const isOn = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
const holdsPage = (group: NavGroup, pathname: string) => group.children.some((c) => !c.disabled && isOn(pathname, c.href));
const isGroup = (entry: NavLink | NavGroup): entry is NavGroup => "children" in entry;

/** Adds the group holding this page (the /settings index counts for Settings). */
function withPageGroup(open: string[], pathname: string) {
  const group = NAV.filter(isGroup).find((g) => holdsPage(g, pathname) || pathname === `/${g.id}`);
  return group && !open.includes(group.id) ? [...open, group.id] : open;
}

function ComingSoon({ tip, children }: { tip: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger delay={100} render={children} />
      <TooltipContent side="right">{tip}</TooltipContent>
    </Tooltip>
  );
}

function NavItem({ href, label, icon: Icon, disabled = false }: NavLink) {
  const { setOpenMobile, state, isMobile } = useSidebar();
  const pathname = usePathname();
  if (disabled) {
    return (
      <SidebarMenuItem>
        <ComingSoon tip={state === "collapsed" && !isMobile ? `${label} · Coming soon` : "Coming soon"}>
          <SidebarMenuButton type="button" aria-disabled="true" aria-label={label} className={`${NAV_BUTTON} ${NAV_SOON}`}>
            <Icon />
            <span className={NAV_LABEL}>{label}</span>
          </SidebarMenuButton>
        </ComingSoon>
      </SidebarMenuItem>
    );
  }

  const active = isOn(pathname, href);
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={active}
        tooltip={label}
        render={
          <Link href={href} aria-label={label} aria-current={active ? "page" : undefined} onClick={() => setOpenMobile(false)}>
            <Icon />
            <span className={NAV_LABEL}>{label}</span>
          </Link>
        }
        className={`${NAV_BUTTON} ${NAV_ACTIVE}`}
      />
    </SidebarMenuItem>
  );
}

function NavGroupItem({ group, open, onOpenChange }: { group: NavGroup; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { setOpenMobile, state, isMobile } = useSidebar();
  const pathname = usePathname();
  const { label, icon: Icon, children } = group;
  const holds = holdsPage(group, pathname);

  // Icon rail: the group is one icon with a flyout of its pages.
  if (state === "collapsed" && !isMobile) {
    return (
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            openOnHover
            delay={100}
            closeDelay={150}
            onKeyDown={(e) => e.key === "ArrowRight" && e.currentTarget.click()}
            render={<SidebarMenuButton isActive={holds} aria-label={label} className={`${NAV_BUTTON} ${NAV_ACTIVE}`} />}
          >
            <Icon />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" sideOffset={8} className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-label font-medium text-muted-foreground">{label}</DropdownMenuLabel>
              {children.map((c) =>
                c.disabled ? (
                  <DropdownMenuItem key={c.href} disabled>
                    {c.label}
                    <span className="ml-auto text-xs text-muted-foreground">Coming soon</span>
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    key={c.href}
                    render={<Link href={c.href} aria-current={isOn(pathname, c.href) ? "page" : undefined} />}
                    className={isOn(pathname, c.href) ? "bg-muted font-medium" : undefined}
                  >
                    {c.label}
                  </DropdownMenuItem>
                )
              )}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    );
  }

  return (
    <Collapsible open={open} onOpenChange={onOpenChange} render={<SidebarMenuItem />}>
      {/* A closed group that holds the page carries the marker; an open one leaves it to the page row. */}
      <CollapsibleTrigger render={<SidebarMenuButton isActive={!open && holds} className={`${NAV_BUTTON} ${NAV_ACTIVE}`} />}>
        <Icon />
        <span className={NAV_LABEL}>{label}</span>
        <ChevronRightIcon
          aria-hidden="true"
          className="ml-auto size-4! text-muted-foreground transition-transform duration-150 ease-out group-data-[panel-open]/menu-button:rotate-90 motion-reduce:transition-none"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-150 ease-out data-[ending-style]:h-0 data-[starting-style]:h-0 motion-reduce:transition-none">
        <SidebarMenuSub className="mr-0 pr-0">
          {children.map((c) => (
            <SidebarMenuSubItem key={c.href}>
              {c.disabled ? (
                <ComingSoon tip="Coming soon">
                  <SidebarMenuSubButton render={<button type="button" aria-disabled="true" />} className={`${NAV_SUB} ${NAV_SOON}`}>
                    {c.label}
                  </SidebarMenuSubButton>
                </ComingSoon>
              ) : (
                <SidebarMenuSubButton
                  isActive={isOn(pathname, c.href)}
                  render={
                    <Link
                      href={c.href}
                      aria-current={isOn(pathname, c.href) ? "page" : undefined}
                      onClick={() => setOpenMobile(false)}
                    />
                  }
                  className={`${NAV_SUB} ${NAV_ACTIVE}`}
                >
                  {c.label}
                </SidebarMenuSubButton>
              )}
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function AppSidebar({ openGroups, companyName, role }: { openGroups: string[]; companyName: string; role: Role }) {
  const pathname = usePathname();
  // The page's group is open on the first paint and on every navigation; a hand-closed group stays closed until then.
  const [open, setOpen] = useState(() => withPageGroup(openGroups, pathname));
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setOpen((o) => withPageGroup(o, pathname));
  }

  useEffect(() => {
    document.cookie = `${NAV_GROUPS_COOKIE}=${encodeURIComponent(open.join(","))}; path=/; max-age=31536000; samesite=lax`;
  }, [open]);

  return (
    <Sidebar collapsible="icon" className="h-screen border-r border-sidebar-border bg-sidebar">
      <SidebarContent className="flex h-full flex-col">
        <div className="flex h-14 shrink-0 items-center border-b border-sidebar-border px-4 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <div className="min-w-0 group-data-[collapsible=icon]:hidden">
            <span className="block text-lg leading-6 font-semibold text-sidebar-foreground">Moppo</span>
            {companyName && <span className="block truncate text-xs text-muted-foreground" title={companyName}>{companyName}</span>}
          </div>
          <span aria-hidden="true" className="hidden text-lg font-semibold text-sidebar-foreground group-data-[collapsible=icon]:inline">
            M
          </span>
        </div>
        <div className="flex-1 overflow-y-auto p-2 group-data-[collapsible=icon]:px-0">
          <SidebarGroup>
            <nav aria-label="Main">
              <SidebarMenu className="group-data-[collapsible=icon]:items-center">
                {navFor(role).map((entry) =>
                  isGroup(entry) ? (
                    <NavGroupItem
                      key={entry.id}
                      group={entry}
                      open={open.includes(entry.id)}
                      onOpenChange={(isOpen) =>
                        setOpen((o) => (isOpen ? [...o.filter((id) => id !== entry.id), entry.id] : o.filter((id) => id !== entry.id)))
                      }
                    />
                  ) : (
                    <NavItem key={entry.href} {...entry} />
                  )
                )}
              </SidebarMenu>
            </nav>
          </SidebarGroup>
        </div>
      </SidebarContent>
    </Sidebar>
  );
}

const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  contacts: "Contacts",
  items: "Items",
  stock: "Stock",
  purchases: "Purchases",
  "purchase-orders": "Purchase orders",
  sales: "Sales",
  quotations: "Quotations",
  challans: "Challans",
  payments: "Payments",
  "cash-bank": "Cash and bank",
  notes: "Credit & debit notes",
  return: "Return or correct",
  "supplier-returns": "Supplier returns",
  print: "Print",
  production: "Production",
  orders: "Orders",
  recipes: "Recipes",
  opening: "Opening stock",
  count: "Stock count",
  settings: "Settings",
  company: "Company",
  "custom-fields": "Custom fields",
  "item-setup": "Item types and units",
  team: "Team & roles",
  profile: "Profile",
  edit: "Edit",
  reports: "Reports",
  "sales-register": "Sales register",
  "purchase-register": "Purchase register",
  "gst-summary": "GST summary",
  accountant: "For your accountant",
  profit: "Gross profit",
  receivables: "Receivables",
  payables: "Payables",
};

const NEW_LABELS: Record<string, string> = { contacts: "Add contact", items: "Add item", purchases: "New bill", challans: "New challan", "purchase-orders": "New purchase order", sales: "New invoice", quotations: "New quotation", payments: "Record payment" };
const NEW_PRODUCTION: Record<string, string> = { orders: "Add order", recipes: "Add recipe" };

// The trail follows the sidebar (UI_HANDOFF O2); the home icon is drawn separately.
function computeBreadcrumbs(pathname: string, recordName: string | null, side: string | null) {
  const segments = pathname.split("/").filter(Boolean);
  // A statement sits under the report it came from: Reports > Receivables > the contact.
  if (segments[0] === "reports" && segments[1] === "statement") {
    const from = side === "PAYABLE" ? { label: "Payables", href: "/reports/payables" } : { label: "Receivables", href: "/reports/receivables" };
    return [{ label: "Reports", href: "/reports" }, from, ...(recordName ? [{ label: recordName }] : [])];
  }
  // A page inside a sidebar group starts with the group's name, which is not a page, so not a link.
  const group = NAV.filter(isGroup).find((g) => g.children.some((c) => c.href === `/${segments[0]}`));
  const items: { label: string; href?: string }[] = group ? [{ label: group.label }] : [];
  let path = "";
  for (const segment of segments) {
    path += `/${segment}`;
    // A draft bill has no view page, so its form is just "Draft".
    if (segment === "edit" && segments[0] === "purchases") continue;
    let label = segments[0] === "reports" && segment === "production" ? "Production output" : SEGMENT_LABELS[segment];
    if (segment === "return" && segments[0] === "purchases") label = "Return to supplier";
    if (segment === "new") label = segments[0] === "production" ? NEW_PRODUCTION[segments[1]] : NEW_LABELS[segments[0]];
    // "Production" names the area and is not a page, so not a link.
    if (segment === "production" && segments[0] !== "reports") {
      items.push({ label: label ?? segment });
      continue;
    }
    // A record id never shows; its page supplies the name.
    if (!label && /^c[a-z0-9]{20,}$/.test(segment)) {
      if (!recordName) continue;
      label = recordName;
    }
    items.push({ label: label ?? segment, href: path });
  }
  return items;
}

interface TopBarProps {
  user: { name: string; email: string };
  role: Role;
}

export function TopBar({ user, role }: TopBarProps) {
  const pathname = usePathname();
  const logoutForm = useRef<HTMLFormElement>(null);
  const searchParams = useSearchParams();
  const crumbs = computeBreadcrumbs(pathname, useRecordName(), searchParams.get("side"));
  const router = useRouter();
  useEffect(() => rememberList(pathname, searchParams.toString()), [pathname, searchParams]);
  const home = pathname !== "/dashboard";
  // When space runs out the earlier crumbs shorten first; the last (or the record name before "Edit") keeps its text longest.
  const shrinks = crumbs.length - (crumbs.at(-1)?.label === "Edit" ? 2 : 1);

  return (
    <header className="sticky top-0 z-40 print:hidden flex h-14 items-center justify-between border-b border-border bg-background px-4 md:px-6 lg:px-8">
      <div className="flex flex-1 min-w-0 items-center gap-2">
        <SidebarTrigger aria-label="Toggle navigation" className="size-10 shrink-0" />
        <Breadcrumb className="min-w-0 flex-1">
          <BreadcrumbList className="flex-nowrap">
            {home && (
              <BreadcrumbItem className="shrink-0">
                <BreadcrumbLink
                  render={<Link href="/dashboard" />}
                  aria-label="Dashboard"
                  className="relative flex size-8 items-center justify-center rounded-md outline-none after:absolute after:-inset-1 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <HouseIcon className="size-4" />
                </BreadcrumbLink>
              </BreadcrumbItem>
            )}
            {crumbs.map((crumb, i) => (
              // Phones keep only the page name (and the record name before "Edit"), so it is not cut short.
              <BreadcrumbItem key={i} className={cn("min-w-0", i < shrinks ? "shrink-[8] max-sm:hidden" : i === shrinks ? "shrink" : "shrink-0")}>
                {home && <BreadcrumbSeparator />}
                {i === crumbs.length - 1 ? (
                  <BreadcrumbPage className="truncate">{crumb.label}</BreadcrumbPage>
                ) : crumb.href ? (
                  <BreadcrumbLink
                    render={<Link href={crumb.href} />}
                    className="truncate"
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                      e.preventDefault();
                      router.push(listUrl(crumb.href!));
                    }}
                  >
                    {crumb.label}
                  </BreadcrumbLink>
                ) : (
                  <span className="truncate">{crumb.label}</span>
                )}
              </BreadcrumbItem>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      </div>
      <div className="flex shrink-0 items-center gap-4">
        <GlobalSearch />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                aria-label="Account menu"
                className="group h-10 gap-1.5 rounded-full py-1 pl-1 pr-2.5 data-[popup-open]:bg-muted"
              >
                <Avatar className="h-8 w-8">
                  <AvatarFallback className="bg-primary/10 text-primary">
                    <UserIcon className="size-5" />
                  </AvatarFallback>
                </Avatar>
                <ChevronDownIcon className="size-4 text-muted-foreground transition-transform duration-150 group-data-[popup-open]:rotate-180" />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-56">
            <div className="mb-1 border-b border-border px-1.5 pt-1 pb-2">
              <p className="text-sm font-medium">{user.name}</p>
              <p className="truncate text-xs text-muted-foreground">{user.email}</p>
            </div>
            <DropdownMenuItem render={<Link href="/profile" />}>
              <UserIcon /> Profile
            </DropdownMenuItem>
            {role !== "STAFF" && (
              <DropdownMenuItem render={<Link href="/settings" />}>
                <SettingsIcon /> Settings
              </DropdownMenuItem>
            )}
            <ThemeMenu />
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => logoutForm.current?.requestSubmit()}>
              <LogOutIcon /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <form ref={logoutForm} action={logoutAction} hidden />
      </div>
    </header>
  );
}

export function AppShell({ children, user, role, companyName, openGroups, sidebarOpen }: {
  children: React.ReactNode;
  user: { name: string; email: string };
  role: Role;
  companyName: string;
  openGroups: string[];
  sidebarOpen: boolean;
}) {
  return (
    <SidebarProvider defaultOpen={sidebarOpen} style={{ "--sidebar-width-icon": "4rem" } as React.CSSProperties}>
      <RecordNameProvider>
        <AppSidebar openGroups={openGroups} companyName={companyName} role={role} />
        <SidebarInset>
          <TopBar user={user} role={role} />
          <div data-page className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 md:px-6 lg:px-8 lg:py-8">
            {children}
          </div>
        </SidebarInset>
      </RecordNameProvider>
    </SidebarProvider>
  );
}