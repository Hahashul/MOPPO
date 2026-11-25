"use client";

import { useState } from "react";
import Link from "next/link";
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
      <Link href={href} style={{ textDecoration: "none", color: "inherit" }}>
        <SidebarMenuButton
          className={cn(
            "data-[state=active]:bg-primary/10 data-[state=active]:text-primary",
            "data-[state=active]:border-l-3 data-[state=active]:border-primary",
            "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            "w-full justify-start"
          )}
        >
          <Icon className="size-4 mr-3" />
          {label}
        </SidebarMenuButton>
      </Link>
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
          <Button variant="ghost" size="icon" className="lg:hidden">
            <MenuIcon className="size-5" />
          </Button>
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

interface TopBarProps {
  user: { name: string; email: string };
  breadcrumbItems?: BreadcrumbItemType[];
}

export function TopBar({ user, breadcrumbItems = [] }: TopBarProps) {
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
          <DropdownMenuTrigger>
            <Button variant="ghost" size="icon" className="relative h-9 w-9 rounded-full">
              <Avatar className="h-9 w-9">
                <AvatarFallback className="bg-primary/10 text-primary">
                  <UserIcon className="size-5" />
                </AvatarFallback>
              </Avatar>
              <ChevronDownIcon className="size-4 ml-1 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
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
            <DropdownMenuItem className="text-destructive focus:text-destructive">
              <form action={logoutAction}>
                <Button type="submit" variant="ghost" className="w-full justify-start p-0 h-auto text-destructive focus:text-destructive">
                  Sign out
                </Button>
              </form>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

export function AppShell({ children, user, breadcrumbItems }: {
  children: React.ReactNode;
  user: { name: string; email: string };
  breadcrumbItems?: BreadcrumbItemType[];
}) {
  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <TopBar user={user} breadcrumbItems={breadcrumbItems} />
        <main className="flex-1 max-w-[1280px] mx-auto w-full px-6 py-6">
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}