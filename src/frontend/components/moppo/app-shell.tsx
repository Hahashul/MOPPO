"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "cn";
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
  SidebarSeparator,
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
import {
  LayoutDashboardIcon,
  UsersIcon,
  PackageIcon,
  WarehouseIcon,
  ShoppingCartIcon,
  FactoryIcon,
  TruckIcon,
  CreditCardIcon,
  BarChartIcon,
  Building2Icon,
  SettingsIcon,
  UserIcon,
  ChevronDownIcon,
} from "lucide-react";
import { logoutAction } from "@/backend/modules/auth/actions";
import { RecordNameProvider, useRecordName } from "@/frontend/components/moppo/record-name";

const navigation = [
  {
    group: "Work",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
      { href: "/contacts", label: "Contacts", icon: UsersIcon },
      { href: "/items", label: "Items", icon: PackageIcon },
      { href: "/stock", label: "Stock", icon: WarehouseIcon, disabled: true },
      { href: "/purchases", label: "Purchases", icon: ShoppingCartIcon, disabled: true },
      { href: "/production", label: "Production", icon: FactoryIcon, disabled: true },
      { href: "/sales", label: "Sales", icon: CreditCardIcon, disabled: true },
      { href: "/payments", label: "Payments", icon: TruckIcon, disabled: true },
      { href: "/reports", label: "Reports", icon: BarChartIcon, disabled: true },
    ],
  },
  {
    group: "Settings",
    items: [
      { href: "/settings/company", label: "Company", icon: Building2Icon, disabled: true },
      { href: "/settings/custom-fields", label: "Custom fields", icon: SettingsIcon },
      { href: "/settings/item-setup", label: "Item types & units", icon: PackageIcon },
      { href: "/settings/customer-groups", label: "Customer groups & pricing", icon: UsersIcon, disabled: true },
      { href: "/settings/team", label: "Team & roles", icon: UsersIcon, disabled: true },
      { href: "/settings/tax", label: "Tax", icon: CreditCardIcon, disabled: true },
    ],
  },
];

function NavItem({ href, label, icon: Icon, disabled = false }: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
}) {
  const { setOpenMobile } = useSidebar();
  if (disabled) {
    return (
      <SidebarMenuItem>
        <SidebarMenuButton disabled className="text-muted-foreground">
          <Icon className="size-4 mr-3" />
          {label}
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={
          <Link href={href} onClick={() => setOpenMobile(false)}>
            <Icon className="size-4 mr-3" />
            {label}
          </Link>
        }
        className={cn(
          "data-[state=active]:bg-primary/10 data-[state=active]:text-primary",
          "data-[state=active]:border-l-3 data-[state=active]:border-primary",
          "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
          "w-full justify-start"
        )}
      />
    </SidebarMenuItem>
  );
}

export function AppSidebar() {
  return (
      <Sidebar className="h-screen border-r border-sidebar-border bg-sidebar">
        <SidebarContent className="flex flex-col h-full">
          <div className="flex h-14 items-center px-4 border-b border-sidebar-border">
            <span className="text-lg font-semibold text-sidebar-foreground">Moppo</span>
          </div>
          <div className="flex-1 overflow-y-auto p-2">
            {navigation.map((section) => (
              <SidebarGroup key={section.group}>
                <SidebarGroupLabel className="text-xs uppercase font-medium text-muted-foreground px-2 py-1">
                  {section.group}
                </SidebarGroupLabel>
                <SidebarMenu>
                  {section.items.map((item) => (
                    <NavItem
                      key={item.href}
                      href={item.href}
                      label={item.label}
                      icon={item.icon}
                      disabled={item.disabled}
                    />
                  ))}
                </SidebarMenu>
                <SidebarSeparator />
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
  "item-setup": "Item types & units",
  edit: "Edit",
};

// Segments with no page of their own are shown as plain text.
const NO_PAGE = new Set(["settings", "edit"]);

function computeBreadcrumbs(pathname: string, recordName: string | null) {
  const segments = pathname.split("/").filter(Boolean);
  const items: { label: string; href?: string }[] = [];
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
  const breadcrumbItems = computeBreadcrumbs(pathname, useRecordName());
  
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border bg-background px-4 md:px-6 lg:px-8">
      <div className="flex flex-1 min-w-0 items-center gap-2">
        <SidebarTrigger aria-label="Open navigation" className="size-10 md:hidden" />
        <Breadcrumb className="truncate">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="/dashboard">Home</BreadcrumbLink>
            </BreadcrumbItem>
            {breadcrumbItems.map((item, i) => (
              <BreadcrumbItem key={i}>
                <BreadcrumbSeparator />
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
          <DropdownMenuContent align="end" className="w-56 shadow-elevation-2">
            <div className="px-4 py-2 border-b border-border">
              <p className="text-sm font-medium">{user.name}</p>
              <p className="text-xs text-muted-foreground truncate">{user.email}</p>
            </div>
            <DropdownMenuItem>
              <Link href="/settings/profile" className="flex w-full">Profile</Link>
            </DropdownMenuItem>
            <DropdownMenuItem>
              <Link href="/settings/account" className="flex w-full">Settings</Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              render={<form action={logoutAction} className="w-full" />}
              className="text-destructive focus:text-destructive"
            >
              <button type="submit" className="w-full justify-start text-left text-destructive focus:text-destructive">
                Sign out
              </button>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

export function AppShell({ children, user }: {
  children: React.ReactNode;
  user: { name: string; email: string };
}) {
  return (
    <SidebarProvider>
      <RecordNameProvider>
        <AppSidebar />
        <SidebarInset>
          <TopBar user={user} />
          <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 md:px-6 lg:px-8 lg:py-8">
            {children}
          </main>
        </SidebarInset>
      </RecordNameProvider>
    </SidebarProvider>
  );
}