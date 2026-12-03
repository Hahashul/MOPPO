"use client";

import { useState } from "react";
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
} from "@/frontend/components/ui/sidebar";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
} from "@/frontend/components/ui/sheet";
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
  MenuIcon,
  UserIcon,
  ChevronDownIcon,
} from "lucide-react";
import { logoutAction } from "@/backend/modules/auth/actions";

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
          <Link href={href} style={{ textDecoration: "none", color: "inherit" }}>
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
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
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

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetTrigger>
          <MenuIcon className="size-5 lg:hidden" />
        </SheetTrigger>
        <SheetContent side="right" className="w-72 max-w-[288px] p-0">
          <div className="flex h-14 items-center px-4 border-b border-sidebar-border">
            <span className="text-lg font-semibold">Moppo</span>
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
        </SheetContent>
      </Sheet>
    </>
  );
}

interface BreadcrumbItemType {
  label: string;
  href?: string;
}

function computeBreadcrumbs(pathname: string): BreadcrumbItemType[] {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return [];
  
  const items: BreadcrumbItemType[] = [];
  let currentPath = "";
  
  for (const segment of segments) {
    currentPath += `/${segment}`;
    let label = segment.replace(/-/g, " ").replace(/\b\w/g, (l) => l.toUpperCase());
    
    // Special cases
    if (segment === "custom-fields") label = "Custom fields";
    else if (segment === "item-setup") label = "Item types & units";
    else if (segment === "dashboard") label = "Dashboard";
    else if (segment === "contacts") label = "Contacts";
    else if (segment === "new") label = segments[0] === "items" ? "Add item" : "Add contact";
    else if (segment === "settings") label = "Settings";
    else if (segment === "custom-fields") label = "Custom fields";
    else if (segment === "item-setup") label = "Item types & units";
    else if (segment === "company") label = "Company";
    else if (segment === "customer-groups") label = "Customer groups & pricing";
    else if (segment === "team") label = "Team & roles";
    else if (segment === "tax") label = "Tax";
    else if (segment === "profile") label = "Profile";
    else if (segment === "account") label = "Account";
    // Record ids (cuid) should never leak into the breadcrumb.
    else if (/^c[a-z0-9]{20,}$/.test(segment)) label = "Details";
    
    items.push({ label, href: currentPath });
  }
  
  return items;
}

interface TopBarProps {
  user: { name: string; email: string };
}

export function TopBar({ user }: TopBarProps) {
  const pathname = usePathname();
  const breadcrumbItems = computeBreadcrumbs(pathname);
  
  return (
    <header className="h-14 border-b border-border bg-background px-6 flex items-center justify-between sticky top-0 z-40">
      <div className="flex-1 min-w-0">
        <Breadcrumb className="truncate">
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink href="/dashboard">Home</BreadcrumbLink>
            </BreadcrumbItem>
            {breadcrumbItems.map((item) => (
              <BreadcrumbItem key={item.label}>
                <BreadcrumbSeparator />
                {item.href ? (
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
      <AppSidebar />
      <SidebarInset>
        <TopBar user={user} />
        <main className="flex-1 max-w-[1280px] mx-auto w-full px-6 py-6">
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}