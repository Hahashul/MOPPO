// App navigation, shared by the sidebar and the /settings index page.
import {
  BanknoteIcon,
  BarChartIcon,
  Building2Icon,
  FactoryIcon,
  FileDiffIcon,
  FileInputIcon,
  FileOutputIcon,
  TruckIcon,
  ClipboardListIcon,
  FileTextIcon,
  LandmarkIcon,
  LayoutDashboardIcon,
  PackageIcon,
  ReceiptTextIcon,
  SettingsIcon,
  ShoppingCartIcon,
  Undo2Icon,
  UsersIcon,
  WarehouseIcon,
  type LucideIcon,
} from "lucide-react";
import type { Role } from "@prisma/client";

export type NavLink = { href: string; label: string; icon: LucideIcon; disabled?: boolean; for?: "manager" | "owner" };
export type NavGroup = { id: string; label: string; icon: LucideIcon; children: NavLink[] };

export const SETTINGS_NAV: NavLink[] = [
  { href: "/settings/company", label: "Company", icon: Building2Icon, for: "manager" },
  { href: "/settings/custom-fields", label: "Custom fields", icon: SettingsIcon, for: "manager" },
  { href: "/settings/item-setup", label: "Item types and units", icon: PackageIcon, for: "manager" },
  { href: "/settings/team", label: "Team & roles", icon: UsersIcon, for: "owner" },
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
      { href: "/production/orders", label: "Production", icon: FactoryIcon },
    ],
  },
  {
    id: "buying",
    label: "Buying",
    icon: ShoppingCartIcon,
    children: [
      { href: "/purchase-orders", label: "Purchase orders", icon: ClipboardListIcon, for: "manager" },
      { href: "/purchases", label: "Purchases", icon: FileInputIcon, for: "manager" },
      { href: "/supplier-returns", label: "Supplier returns", icon: Undo2Icon, for: "manager" },
    ],
  },
  {
    id: "selling",
    label: "Selling",
    icon: ReceiptTextIcon,
    children: [
      { href: "/quotations", label: "Quotations", icon: FileTextIcon },
      { href: "/challans", label: "Challans", icon: TruckIcon },
      { href: "/sales", label: "Sales", icon: FileOutputIcon },
      { href: "/notes", label: "Credit & debit notes", icon: FileDiffIcon },
      { href: "/payments", label: "Payments", icon: BanknoteIcon },
    ],
  },
  { href: "/cash-bank", label: "Cash and bank", icon: LandmarkIcon, for: "manager" },
  { href: "/reports", label: "Reports", icon: BarChartIcon },
  { id: "settings", label: "Settings", icon: SettingsIcon, children: SETTINGS_NAV },
];

const may = (role: Role, link: NavLink) => !link.for || (link.for === "owner" ? role === "OWNER" : role !== "STAFF");

export const settingsFor = (role: Role) => SETTINGS_NAV.filter((c) => may(role, c));

/** The menu this role may see; a group left with no pages is dropped. */
export function navFor(role: Role): (NavLink | NavGroup)[] {
  return NAV.flatMap<NavLink | NavGroup>((e) => {
    if (!("children" in e)) return may(role, e) ? [e] : [];
    const children = e.children.filter((c) => may(role, c));
    return children.length ? [{ ...e, children }] : [];
  });
}

/** Open group ids, comma-separated; read by the (app) layout so the first paint is right. */
export const NAV_GROUPS_COOKIE = "moppo_nav_groups";
export const DEFAULT_OPEN_GROUPS = ["inventory", "buying", "selling", "settings"];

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
