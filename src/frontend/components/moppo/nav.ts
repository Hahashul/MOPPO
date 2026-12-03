// App navigation, shared by the sidebar and the /settings index page.
import {
  BarChartIcon,
  Building2Icon,
  CreditCardIcon,
  FactoryIcon,
  LayoutDashboardIcon,
  PackageIcon,
  SettingsIcon,
  ShoppingCartIcon,
  TruckIcon,
  UsersIcon,
  WarehouseIcon,
  type LucideIcon,
} from "lucide-react";

export type NavLink = { href: string; label: string; icon: LucideIcon; disabled?: boolean };

export const WORK_NAV: NavLink[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
  { href: "/contacts", label: "Contacts", icon: UsersIcon },
  { href: "/items", label: "Items", icon: PackageIcon },
  { href: "/stock", label: "Stock", icon: WarehouseIcon, disabled: true },
  { href: "/purchases", label: "Purchases", icon: ShoppingCartIcon, disabled: true },
  { href: "/production", label: "Production", icon: FactoryIcon, disabled: true },
  { href: "/sales", label: "Sales", icon: CreditCardIcon, disabled: true },
  { href: "/payments", label: "Payments", icon: TruckIcon, disabled: true },
  { href: "/reports", label: "Reports", icon: BarChartIcon, disabled: true },
];

export const SETTINGS_NAV: NavLink[] = [
  { href: "/settings/company", label: "Company", icon: Building2Icon, disabled: true },
  { href: "/settings/custom-fields", label: "Custom fields", icon: SettingsIcon },
  { href: "/settings/item-setup", label: "Item types and units", icon: PackageIcon },
  { href: "/settings/customer-groups", label: "Customer groups & pricing", icon: UsersIcon, disabled: true },
  { href: "/settings/team", label: "Team & roles", icon: UsersIcon, disabled: true },
  { href: "/settings/tax", label: "Tax", icon: CreditCardIcon, disabled: true },
];
