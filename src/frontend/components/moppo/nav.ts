// App navigation, shared by the sidebar and the /settings index page.
import {
  BanknoteIcon,
  BarChartIcon,
  Building2Icon,
  FactoryIcon,
  FileInputIcon,
  FileOutputIcon,
  LayoutDashboardIcon,
  PackageIcon,
  ReceiptTextIcon,
  SettingsIcon,
  ShoppingCartIcon,
  UsersIcon,
  WarehouseIcon,
  type LucideIcon,
} from "lucide-react";

export type NavLink = { href: string; label: string; icon: LucideIcon; disabled?: boolean };
export type NavGroup = { id: string; label: string; icon: LucideIcon; children: NavLink[] };

export const SETTINGS_NAV: NavLink[] = [
  { href: "/settings/company", label: "Company", icon: Building2Icon },
  { href: "/settings/custom-fields", label: "Custom fields", icon: SettingsIcon },
  { href: "/settings/item-setup", label: "Item types and units", icon: PackageIcon },
  { href: "/settings/team", label: "Team & roles", icon: UsersIcon, disabled: true },
];

export const NAV: (NavLink | NavGroup)[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
  { href: "/contacts", label: "Contacts", icon: UsersIcon },
  {
    id: "inventory",
    label: "Inventory",
    icon: PackageIcon,
    children: [
      { href: "/items", label: "Items", icon: PackageIcon },
      { href: "/stock", label: "Stock", icon: WarehouseIcon },
      { href: "/production", label: "Production", icon: FactoryIcon, disabled: true },
    ],
  },
  {
    id: "buying",
    label: "Buying",
    icon: ShoppingCartIcon,
    children: [{ href: "/purchases", label: "Purchases", icon: FileInputIcon }],
  },
  {
    id: "selling",
    label: "Selling",
    icon: ReceiptTextIcon,
    children: [
      { href: "/sales", label: "Sales", icon: FileOutputIcon, disabled: true },
      { href: "/payments", label: "Payments", icon: BanknoteIcon, disabled: true },
      // shortcut: placeholder href, the real one is decided when the page is built (O12).
      { href: "/customer-groups", label: "Customer groups & pricing", icon: UsersIcon, disabled: true },
    ],
  },
  { href: "/reports", label: "Reports", icon: BarChartIcon, disabled: true },
  { id: "settings", label: "Settings", icon: SettingsIcon, children: SETTINGS_NAV },
];

/** Open group ids, comma-separated; read by the (app) layout so the first paint is right. */
export const NAV_GROUPS_COOKIE = "moppo_nav_groups";
export const DEFAULT_OPEN_GROUPS = ["inventory", "settings"];

/** The saved cookie value as known group ids only; a missing or undecodable value gives the defaults. */
export function parseOpenGroups(saved: string | undefined): string[] {
  if (saved === undefined) return DEFAULT_OPEN_GROUPS;
  let ids: string[];
  try {
    ids = decodeURIComponent(saved).split(",");
  } catch {
    return DEFAULT_OPEN_GROUPS;
  }
  return NAV.flatMap((e) => ("children" in e && ids.includes(e.id) ? [e.id] : []));
}
