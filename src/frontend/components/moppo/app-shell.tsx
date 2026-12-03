"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import {
  Sidebar,
  SidebarProvider,
  SidebarInset,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarTrigger,
  useSidebar,
} from "@/frontend/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/frontend/components/ui/dropdown-menu";
import {
  Button,
} from "@/frontend/components/ui/button";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/frontend/components/ui/breadcrumb";
import {
  Avatar,
  AvatarFallback,
} from "@/frontend/components/ui/avatar";
import { ChevronDownIcon, LogOutIcon, SettingsIcon, UserIcon } from "lucide-react";
import { logoutAction } from "@/backend/modules/auth/actions";
import { RecordNameProvider, useRecordName } from "@/frontend/components/moppo/record-name";
import { SETTINGS_NAV, WORK_NAV, type NavLink } from "@/frontend/components/moppo/nav";

const NAVIGATION = [
  { group: "Work", items: WORK_NAV },
  { group: "Settings", items: SETTINGS_NAV },
];

// Full width: 18px icons. Icon rail (collapsed): 20px icons in a 44px button.
const NAV_BUTTON =
  "gap-3 [&_svg]:size-[18px] group-data-[collapsible=icon]:size-11! group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:p-0! group-data-[collapsible=icon]:[&_svg]:size-5";
const NAV_ACTIVE =
  "data-active:bg-muted data-active:text-foreground data-active:[&_svg]:text-primary " +
  "data-active:before:absolute data-active:before:inset-y-1.5 data-active:before:left-0 data-active:before:w-0.5 data-active:before:rounded-full data-active:before:bg-primary";
const NAV_LABEL = "group-data-[collapsible=icon]:hidden";

function NavItem({ href, label, icon: Icon, disabled = false }: NavLink) {
  const { setOpenMobile } = useSidebar();
  const pathname = usePathname();
  if (disabled) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton disabled className={`${NAV_BUTTON} text-muted-foreground`}>
          <Icon />
          <span className={NAV_LABEL}>{label}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={pathname === href || pathname.startsWith(`${href}/`)}
        tooltip={label}
        render={
          <Link href={href} aria-label={label} onClick={() => setOpenMobile(false)}>
            <Icon />
            <span className={NAV_LABEL}>{label}</span>
          </Link>
        }
        className={`${NAV_BUTTON} ${NAV_ACTIVE}`}
      />
    </SidebarMenuItem>
  );
}

export function AppSidebar() {
  return (
    <Sidebar collapsible="icon" className="h-screen border-r border-sidebar-border bg-sidebar">
      <SidebarContent className="flex h-full flex-col">
        <div className="flex h-14 shrink-0 items-center border-b border-sidebar-border px-4 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <span className="text-lg font-semibold text-sidebar-foreground group-data-[collapsible=icon]:hidden">Moppo</span>
          <span aria-hidden="true" className="hidden text-lg font-semibold text-sidebar-foreground group-data-[collapsible=icon]:inline">
            M
          </span>
        </div>
        <div className="flex-1 overflow-y-auto p-2 group-data-[collapsible=icon]:px-0">
          {NAVIGATION.map((section) => (
            <SidebarGroup key={section.group}>
              <SidebarGroupLabel className="px-2 text-xs font-medium text-muted-foreground">{section.group}</SidebarGroupLabel>
              <SidebarMenu className="group-data-[collapsible=icon]:items-center">
                {section.items.map((item) => (
                  <NavItem key={item.href} {...item} />
                ))}
              </SidebarMenu>
            </SidebarGroup>
          ))}
        </div>
      </SidebarContent>
    </Sidebar>
  );
}

const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  contacts: "Contacts",
  items: "Items",
  settings: "Settings",
  "custom-fields": "Custom fields",
  "item-setup": "Item types and units",
  profile: "Profile",
  edit: "Edit",
};

// Segments with no page of their own are shown as plain text.
const NO_PAGE = new Set(["edit"]);

function computeBreadcrumbs(pathname: string, recordName: string | null) {
  const segments = pathname.split("/").filter(Boolean);
  // Dashboard is the root crumb; on the dashboard it is the only one.
  const items: { label: string; href?: string }[] =
    segments[0] === "dashboard" ? [] : [{ label: "Dashboard", href: "/dashboard" }];
  let path = "";
  for (const segment of segments) {
    path += `/${segment}`;
    let label = SEGMENT_LABELS[segment];
    if (segment === "new") label = segments[0] === "items" ? "Add item" : "Add contact";
    // A record id never shows; its page supplies the name.
    if (!label && /^c[a-z0-9]{20,}$/.test(segment)) {
      if (!recordName) continue;
      label = recordName;
    }
    items.push({ label: label ?? segment, href: NO_PAGE.has(segment) ? undefined : path });
  }
  return items;
}

interface TopBarProps {
  user: { name: string; email: string };
}

export function TopBar({ user }: TopBarProps) {
  const pathname = usePathname();
  const logoutForm = useRef<HTMLFormElement>(null);
  const breadcrumbItems = computeBreadcrumbs(pathname, useRecordName());
  
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border bg-background px-4 md:px-6 lg:px-8">
      <div className="flex flex-1 min-w-0 items-center gap-2">
        <SidebarTrigger aria-label="Toggle navigation" className="size-10" />
        <Breadcrumb className="truncate">
          <BreadcrumbList>
            {breadcrumbItems.map((item, i) => (
              <BreadcrumbItem key={i}>
                {i > 0 && <BreadcrumbSeparator />}
                {item.href && i < breadcrumbItems.length - 1 ? (
                  <BreadcrumbLink href={item.href}>{item.label}</BreadcrumbLink>
                ) : (
                  <BreadcrumbPage>{item.label}</BreadcrumbPage>
                )}
              </BreadcrumbItem>
            ))}
          </BreadcrumbList>
        </Breadcrumb>
      </div>
      <div className="flex items-center gap-4">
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
            <DropdownMenuItem render={<Link href="/settings" />}>
              <SettingsIcon /> Settings
            </DropdownMenuItem>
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

export function AppShell({ children, user }: {
  children: React.ReactNode;
  user: { name: string; email: string };
}) {
  return (
    <SidebarProvider style={{ "--sidebar-width-icon": "4rem" } as React.CSSProperties}>
      <RecordNameProvider>
        <AppSidebar />
        <SidebarInset>
          <TopBar user={user} />
          <div className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 md:px-6 lg:px-8 lg:py-8">
            {children}
          </div>
        </SidebarInset>
      </RecordNameProvider>
    </SidebarProvider>
  );
}