import type { UserRole } from "@/lib/auth/types";

export type PrimaryNavKey = "today" | "leads" | "import" | "accounts" | "insights";

export interface PrimaryNavDefinition {
  key: PrimaryNavKey;
  label: string;
  href: "/" | "/leads" | "/upload" | "/accounts" | "/insights";
  roles: readonly UserRole[];
  hasBadge: boolean;
  description: string;
}

/**
 * Single source of truth for primary sidebar navigation.
 * Every role sees at most 5 primary items; unauthorized items are omitted (never grayed out).
 */
export const PRIMARY_NAV_ITEMS: readonly PrimaryNavDefinition[] = [
  {
    key: "today",
    label: "Today",
    href: "/",
    roles: ["admin", "manager", "marketing"],
    hasBadge: true,
    description: "Prioritized replies, follow-ups, drafts, and meetings",
  },
  {
    key: "leads",
    label: "Leads",
    href: "/leads",
    roles: ["admin", "manager", "marketing"],
    hasBadge: true,
    description: "Lead register, possible duplicates, and meetings",
  },
  {
    key: "import",
    label: "Import",
    href: "/upload",
    roles: ["admin", "manager", "marketing"],
    hasBadge: true,
    description: "Upload spreadsheets, map columns, and review submissions",
  },
  {
    key: "accounts",
    label: "Accounts",
    href: "/accounts",
    roles: ["admin", "manager", "marketing"],
    hasBadge: true,
    description: "All outreach accounts and LinkedIn profiles",
  },
  {
    key: "insights",
    label: "Insights",
    href: "/insights",
    roles: ["admin", "manager"],
    hasBadge: false,
    description: "Pipeline overview, date-range reports, and activity log",
  },
] as const;

export const LEGACY_REDIRECTS: Readonly<Record<string, string>> = {
  "/inbox": "/?tab=replies",
  "/follow-ups": "/?tab=follow-ups",
  "/drafts": "/?tab=drafts",
  "/meetings": "/leads?view=meetings",
  "/review": "/leads?view=review",
  "/linkedin": "/accounts?platform=linkedin",
  "/reports": "/insights?tab=reports",
  "/activity": "/insights?tab=activity",
};

export function getNavItemsForRole(role: UserRole): PrimaryNavDefinition[] {
  return PRIMARY_NAV_ITEMS.filter((item) => item.roles.includes(role));
}

export function canRoleAccessSettings(role: UserRole): boolean {
  return role === "admin";
}

export function canRoleAccessInsights(role: UserRole): boolean {
  return role === "admin" || role === "manager";
}

export function canRoleAccessPath(role: UserRole, pathname: string): boolean {
  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    return canRoleAccessSettings(role);
  }
  if (pathname === "/insights" || pathname.startsWith("/insights/")) {
    return canRoleAccessInsights(role);
  }
  return true;
}

export function getPageTitleForPath(pathname: string): string {
  if (pathname === "/") return "Today";
  if (pathname === "/leads") return "Leads";
  if (pathname.startsWith("/leads/")) return "Lead Detail";
  if (pathname === "/upload") return "Import";
  if (pathname === "/accounts") return "Accounts";
  if (pathname.startsWith("/accounts/") || pathname.startsWith("/linkedin/")) {
    return "Account Detail";
  }
  if (pathname === "/insights") return "Insights";
  if (pathname.startsWith("/lists/")) return "Source List";
  if (pathname === "/chat") return "Team Chat";
  if (pathname === "/settings") return "Settings";
  return "Lead Dashboard";
}
