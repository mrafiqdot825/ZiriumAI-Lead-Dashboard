"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BarChart3,
  Bookmark,
  CalendarClock,
  FileEdit,
  FolderOpen,
  History,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Upload,
  UserCircle2,
  Users,
  Video,
  X,
} from "lucide-react";
import { LinkedInIcon } from "@/components/icons/linkedin-icon";
import { isRouteActive, useSidebarSeen } from "@/components/shell/use-sidebar-seen";
import { useBootstrap, useSidebarCounts } from "@/lib/api/queries";
import type { SessionUser } from "@/lib/auth/types";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  badge?: number;
  highlightBadge?: boolean;
  ready?: boolean;
}

export function AppShell({
  initialUser,
  initialSidebarCollapsed = false,
  children,
}: {
  initialUser: SessionUser;
  initialSidebarCollapsed?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    initialSidebarCollapsed,
  );
  const [signingOut, setSigningOut] = useState(false);

  function toggleSidebarCollapsed() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      document.cookie = `ld_sidebar_collapsed=${next ? "1" : "0"}; Path=/; Max-Age=31536000; SameSite=Lax`;
      return next;
    });
  }

  // Rule #1 of ENDPOINTS.md: fire bootstrap (L) and sidebar/counts (S) in parallel
  const { data: bootstrap, error: bootstrapError } = useBootstrap();
  const { data: counts, error: countsError } = useSidebarCounts();

  useEffect(() => {
    if (bootstrapError?.status === 401 || countsError?.status === 401) {
      queryClient.clear();
      router.push("/login");
    }
  }, [bootstrapError, countsError, queryClient, router]);

  const user = bootstrap?.user ?? initialUser;
  const statuses = bootstrap?.statuses ?? [];

  // Derive Inbox (replied) and Meetings counts from by_status
  const repliedStatusIds = statuses
    .filter((s) => s.code === "replied")
    .map((s) => String(s.id));
  const meetingStatusIds = statuses
    .filter((s) =>
      ["meeting_agreed", "meeting_done", "proposal_sent", "won"].includes(
        s.code,
      ),
    )
    .map((s) => String(s.id));

  const repliedCount = repliedStatusIds.reduce(
    (sum, id) => sum + (counts?.by_status[id] ?? 0),
    0,
  );
  const meetingsCount = meetingStatusIds.reduce(
    (sum, id) => sum + (counts?.by_status[id] ?? 0),
    0,
  );
  const reviewTotal =
    (counts?.open_duplicates ?? 0) + (counts?.needs_review_leads ?? 0);

  const linkedinAccountsCount =
    counts?.linkedin_accounts_count ??
    bootstrap?.accounts.filter((a) => a.platform === "linkedin").length ??
    0;
  const totalAccountsCount =
    counts?.accounts_count ?? bootstrap?.accounts.length ?? 0;
  const pendingStagedUploads = counts?.pending_staged_uploads ?? 0;

  const currentCounts = useMemo(
    () => ({
      "/accounts": totalAccountsCount,
      "/linkedin": linkedinAccountsCount,
      "/leads": counts?.total_leads ?? 0,
      "/inbox": repliedCount,
      "/follow-ups": counts?.follow_ups_due ?? 0,
      "/drafts": counts?.drafts_due_today ?? 0,
      "/meetings": meetingsCount,
      "/upload": pendingStagedUploads,
      "/review": reviewTotal,
    }),
    [
      totalAccountsCount,
      linkedinAccountsCount,
      counts?.total_leads,
      repliedCount,
      counts?.follow_ups_due,
      counts?.drafts_due_today,
      meetingsCount,
      pendingStagedUploads,
      reviewTotal,
    ],
  );

  const countsReady = Boolean(counts && bootstrap);
  const { getBadgeCount, markTabSeen } = useSidebarSeen(
    user.id,
    pathname,
    currentCounts,
    countsReady,
  );

  const accountsBadge = getBadgeCount("/accounts");
  const linkedinBadge = getBadgeCount("/linkedin");
  const leadsBadge = getBadgeCount("/leads");
  const inboxBadge = getBadgeCount("/inbox");
  const followUpsBadge = getBadgeCount("/follow-ups");
  const draftsBadge = getBadgeCount("/drafts");
  const meetingsBadge = getBadgeCount("/meetings");
  const uploadBadge = getBadgeCount("/upload");
  const reviewBadge = getBadgeCount("/review");
  const chatBadge = isRouteActive("/chat", pathname) ? 0 : (counts?.unread_chat ?? 0);

  const primaryNav: NavItem[] = [
    { label: "Dashboard", href: "/", icon: LayoutDashboard, ready: true },
    ...(user.role === "admin"
      ? [
          {
            label: "Accounts",
            href: "/accounts",
            icon: UserCircle2,
            badge: accountsBadge,
            highlightBadge: accountsBadge > 0,
            ready: true,
          },
        ]
      : []),
    {
      label: "LinkedIn",
      href: "/linkedin",
      icon: LinkedInIcon,
      badge: linkedinBadge,
      highlightBadge: linkedinBadge > 0,
      ready: true,
    },
    {
      label: "Leads",
      href: "/leads",
      icon: Users,
      badge: leadsBadge,
      highlightBadge: leadsBadge > 0,
      ready: true,
    },
    {
      label: "Inbox",
      href: "/inbox",
      icon: Inbox,
      badge: inboxBadge,
      highlightBadge: inboxBadge > 0,
      ready: true,
    },
    {
      label: "Follow-ups",
      href: "/follow-ups",
      icon: CalendarClock,
      badge: followUpsBadge,
      highlightBadge: followUpsBadge > 0,
      ready: true,
    },
    {
      label: "Drafts",
      href: "/drafts",
      icon: FileEdit,
      badge: draftsBadge,
      highlightBadge: draftsBadge > 0,
      ready: true,
    },
    {
      label: "Meetings",
      href: "/meetings",
      icon: Video,
      badge: meetingsBadge,
      highlightBadge: meetingsBadge > 0,
      ready: true,
    },
  ];

  const operationsNav: NavItem[] = [
    {
      label: "Import",
      href: "/upload",
      icon: Upload,
      badge: uploadBadge,
      highlightBadge: uploadBadge > 0,
      ready: true,
    },
    {
      label: "Needs Review",
      href: "/review",
      icon: AlertTriangle,
      badge: reviewBadge,
      highlightBadge: reviewBadge > 0,
      ready: true,
    },
    { label: "Activity Log", href: "/activity", icon: History, ready: true },
    {
      label: "Team Chat",
      href: "/chat",
      icon: MessageSquare,
      badge: chatBadge,
      highlightBadge: chatBadge > 0,
      ready: true,
    },
    { label: "Reports", href: "/reports", icon: BarChart3, ready: true },
    ...(user.role === "admin"
      ? [{ label: "Settings", href: "/settings", icon: Settings, ready: true }]
      : []),
  ];

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      queryClient.clear();
      router.push("/login");
      router.refresh();
    }
  }

  function renderNavItem(item: NavItem, compact: boolean) {
    const Icon = item.icon;
    const active =
      item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
    const hasBadge = typeof item.badge === "number" && item.badge > 0;
    const compactBadgeText =
      hasBadge && item.badge! > 99 ? "99+" : String(item.badge ?? "");

    if (item.ready) {
      return (
        <Link
          key={item.href}
          href={item.href}
          title={
            compact
              ? hasBadge
                ? `${item.label} (${item.badge})`
                : item.label
              : undefined
          }
          onClick={() => {
            markTabSeen(item.href);
            setMobileOpen(false);
          }}
          className={
            active
              ? `relative flex items-center ${compact ? "justify-center px-2.5" : "justify-between px-3.5"} rounded-xl bg-brand-blue py-2.5 text-[15px] font-semibold text-brand-ink shadow-xs transition-colors`
              : `relative flex items-center ${compact ? "justify-center px-2.5" : "justify-between px-3.5"} rounded-xl py-2.5 text-[15px] font-medium text-white/90 transition-colors hover:bg-white/10 hover:text-white`
          }
        >
          <span className="flex items-center gap-3 truncate">
            <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
            {compact ? null : <span className="truncate">{item.label}</span>}
          </span>
          {!compact && hasBadge ? (
            <span
              className={
                item.highlightBadge
                  ? "rounded-full bg-amber-300 px-2.5 py-0.5 text-xs font-semibold text-slate-950"
                  : active
                    ? "rounded-full bg-brand-ink/15 px-2.5 py-0.5 text-xs font-semibold text-brand-ink"
                    : "rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium text-white"
              }
            >
              {item.badge}
            </span>
          ) : null}
          {compact && hasBadge ? (
            <span
              aria-label={`${item.badge} notifications`}
              className={
                item.highlightBadge
                  ? "absolute top-0.5 right-0.5 min-w-[18px] rounded-full bg-amber-300 px-1 py-0.5 text-center text-[10px] leading-none font-bold text-slate-950 ring-2 ring-brand-cyan-deep"
                  : active
                    ? "absolute top-0.5 right-0.5 min-w-[18px] rounded-full bg-brand-ink px-1 py-0.5 text-center text-[10px] leading-none font-semibold text-white ring-2 ring-brand-blue"
                    : "absolute top-0.5 right-0.5 min-w-[18px] rounded-full bg-white/25 px-1 py-0.5 text-center text-[10px] leading-none font-semibold text-white ring-2 ring-brand-cyan-deep"
              }
            >
              {compactBadgeText}
            </span>
          ) : null}
        </Link>
      );
    }

    return (
      <span
        key={item.href}
        title={
          compact
            ? `${item.label}${hasBadge ? ` (${item.badge})` : ""} (coming in a later phase)`
            : "Coming in a later phase"
        }
        aria-disabled="true"
        className={`relative flex cursor-not-allowed items-center ${compact ? "justify-center px-2.5" : "justify-between px-3.5"} rounded-xl py-2.5 text-[15px] font-medium text-white/60`}
      >
        <span className="flex items-center gap-3 truncate">
          <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
          {compact ? null : <span className="truncate">{item.label}</span>}
        </span>
        {!compact && hasBadge ? (
          <span
            className={
              item.highlightBadge
                ? "rounded-full bg-amber-300/90 px-2 py-0.5 text-xs font-semibold text-slate-950"
                : "rounded-full bg-white/15 px-2 py-0.5 text-xs font-medium text-white/90"
            }
          >
            {item.badge}
          </span>
        ) : null}
        {compact && hasBadge ? (
          <span
            aria-label={`${item.badge} notifications`}
            className={
              item.highlightBadge
                ? "absolute top-0.5 right-0.5 min-w-[18px] rounded-full bg-amber-300/90 px-1 py-0.5 text-center text-[10px] leading-none font-bold text-slate-950 ring-2 ring-brand-cyan-deep"
                : "absolute top-0.5 right-0.5 min-w-[18px] rounded-full bg-white/20 px-1 py-0.5 text-center text-[10px] leading-none font-semibold text-white/90 ring-2 ring-brand-cyan-deep"
            }
          >
            {compactBadgeText}
          </span>
        ) : null}
      </span>
    );
  }

  function renderSidebarContent(compact: boolean) {
    return (
      <div className="flex h-full flex-col justify-between bg-brand-cyan-deep text-white">
        <div
          className={`flex flex-1 flex-col gap-5 overflow-y-auto ${compact ? "px-2" : "px-3"} py-4`}
        >
          {/* Brand header + desktop expand/collapse button */}
          <div
            className={`flex items-center ${
              compact ? "flex-col gap-2" : "justify-between px-1"
            }`}
          >
            <Link
              href="/"
              title="Zirium Lead Dashboard"
              className="flex items-center gap-2.5"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white p-1 shadow-xs">
                <Image
                  src="/images/zirium-mark.jpg"
                  alt="Zirium logo"
                  width={28}
                  height={34}
                  className="h-full w-auto object-contain"
                  priority
                />
              </span>
              {compact ? null : (
                <div className="leading-tight">
                  <span className="block text-sm font-semibold tracking-tight text-white">
                    Zirium
                  </span>
                  <span className="block text-[11px] text-white/75">
                    Lead Dashboard
                  </span>
                </div>
              )}
            </Link>

            <button
              type="button"
              aria-label={
                sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
              aria-expanded={!sidebarCollapsed}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={toggleSidebarCollapsed}
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/85 transition hover:bg-white/15 hover:text-white lg:inline-flex"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            {compact ? null : (
              <button
                type="button"
                aria-label="Close sidebar"
                onClick={() => setMobileOpen(false)}
                className="rounded-md p-1 text-white/80 hover:bg-white/10 lg:hidden"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>

          {/* Primary workspace links */}
          <nav aria-label="Primary" className="space-y-1">
            {primaryNav.map((item) => renderNavItem(item, compact))}
          </nav>

          {/* Dynamic Accounts (shown inline for non-admin; Admin uses the dedicated Accounts page) */}
          {compact || user.role === "admin" ? null : (
            <section aria-label="Accounts" className="space-y-1">
              <h2 className="px-3 text-xs font-semibold uppercase tracking-wider text-white/65">
                Accounts
              </h2>
              {bootstrap && bootstrap.accounts.length > 0 ? (
                <div className="space-y-0.5">
                  {bootstrap.accounts.map((acc) => {
                    const cnt = counts?.by_account[String(acc.id)] ?? 0;
                    const href =
                      acc.platform === "linkedin"
                        ? `/linkedin/${acc.id}`
                        : `/accounts/${acc.id}`;
                    const active = pathname === href;
                    return (
                      <Link
                        key={acc.id}
                        href={href}
                        onClick={() => setMobileOpen(false)}
                        className={
                          active
                            ? "flex items-center justify-between rounded-lg bg-brand-blue px-3 py-1.5 text-sm font-semibold text-brand-ink"
                            : "flex items-center justify-between rounded-lg px-3 py-1.5 text-sm text-white/90 hover:bg-white/10 hover:text-white"
                        }
                      >
                        <span className="flex items-center gap-2 truncate">
                          <UserCircle2
                            className={
                              active
                                ? "h-4 w-4 shrink-0 text-brand-ink"
                                : "h-4 w-4 shrink-0 text-brand-blue"
                            }
                            aria-hidden="true"
                          />
                          <span className="truncate">{acc.name}</span>
                        </span>
                        <span
                          className={
                            active
                              ? "rounded-full bg-brand-ink/15 px-2 py-0.5 text-xs font-semibold text-brand-ink"
                              : "rounded-full bg-white/10 px-2 py-0.5 text-xs text-white/85"
                          }
                        >
                          {cnt}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <p className="px-3 text-xs text-white/55">
                  No accounts configured yet
                </p>
              )}
            </section>
          )}

          {/* Dynamic Source Lists */}
          {compact ? null : (
            <section aria-label="Source lists" className="space-y-1">
              <h2 className="px-3 text-xs font-semibold uppercase tracking-wider text-white/65">
                Lists / Folders
              </h2>
              {bootstrap && bootstrap.source_lists.length > 0 ? (
                <div className="space-y-0.5">
                  {bootstrap.source_lists.map((list) => {
                    const cnt = counts?.by_source_list[String(list.id)] ?? 0;
                    const href = `/lists/${list.id}`;
                    const active = pathname === href;
                    return (
                      <Link
                        key={list.id}
                        href={href}
                        onClick={() => setMobileOpen(false)}
                        className={
                          active
                            ? "flex items-center justify-between rounded-lg bg-brand-blue px-3 py-1.5 text-sm font-semibold text-brand-ink"
                            : "flex items-center justify-between rounded-lg px-3 py-1.5 text-sm text-white/90 hover:bg-white/10 hover:text-white"
                        }
                      >
                        <span className="flex items-center gap-2 truncate">
                          <FolderOpen
                            className={
                              active
                                ? "h-4 w-4 shrink-0 text-brand-ink"
                                : "h-4 w-4 shrink-0 text-brand-blue"
                            }
                            aria-hidden="true"
                          />
                          <span className="truncate">{list.name}</span>
                        </span>
                        <span
                          className={
                            active
                              ? "rounded-full bg-brand-ink/15 px-2 py-0.5 text-xs font-semibold text-brand-ink"
                              : "rounded-full bg-white/10 px-2 py-0.5 text-xs text-white/85"
                          }
                        >
                          {cnt}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <p className="px-3 text-xs text-white/55">
                  No source lists yet
                </p>
              )}
            </section>
          )}

          {/* Saved Views */}
          {!compact && bootstrap && bootstrap.saved_views.length > 0 ? (
            <section aria-label="Saved views" className="space-y-1">
              <h2 className="px-3 text-xs font-semibold uppercase tracking-wider text-white/65">
                Saved Views
              </h2>
              <div className="space-y-0.5">
                {bootstrap.saved_views.map((view) => (
                  <Link
                    key={view.id}
                    href={`/leads?view=${view.id}`}
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-white/90 hover:bg-white/10 hover:text-white"
                  >
                    <Bookmark
                      className="h-3.5 w-3.5 shrink-0 text-brand-blue"
                      aria-hidden="true"
                    />
                    <span className="truncate">{view.name}</span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* Operations & Admin */}
          <nav
            aria-label="Operations"
            className="space-y-1 border-t border-white/15 pt-3"
          >
            {operationsNav.map((item) => renderNavItem(item, compact))}
          </nav>
        </div>

        {/* Footer user profile & sign out */}
        <div className="border-t border-white/15 p-3.5">
          <div
            className={`flex items-center ${compact ? "justify-center px-1" : "justify-between px-3.5"} gap-2 rounded-xl bg-white/10 py-2.5`}
          >
            {compact ? null : (
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-white">
                  {user.name}
                </p>
                <p className="truncate text-xs capitalize text-white/75">
                  {user.role}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={handleSignOut}
              disabled={signingOut}
              aria-label="Sign out"
              title="Sign out"
              className="rounded-lg p-2 text-white/85 transition hover:bg-white/15 hover:text-white disabled:opacity-50"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full bg-background text-foreground">
      {/* Desktop sidebar */}
      <aside
        className={`relative hidden shrink-0 border-r border-brand-cyan/30 transition-[width] duration-200 lg:block ${
          sidebarCollapsed ? "w-20" : "w-72"
        }`}
      >
        <div className="sticky top-0 h-screen">
          {renderSidebarContent(sidebarCollapsed)}
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-64 max-w-[85vw]">
            {renderSidebarContent(false)}
          </aside>
        </div>
      ) : null}

      {/* Main content area — fills all remaining width */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[var(--border)] bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[var(--border)] p-1.5 text-foreground hover:bg-[var(--surface-secondary)] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold text-foreground">
              {pathname === "/" ? "Dashboard" : "Lead Dashboard"}
            </span>
          </div>

          <div className="flex items-center gap-3 text-xs text-[var(--text-secondary)]">
            {bootstrap?.timezone ? (
              <span className="hidden rounded-full border border-[var(--border)] bg-[var(--surface-secondary)] px-2.5 py-1 font-medium text-foreground sm:inline-block">
                {bootstrap.timezone}
              </span>
            ) : null}
            <span className="rounded-full bg-brand-cyan/10 px-2.5 py-1 font-medium capitalize text-brand-cyan-deep">
              {user.role}
            </span>
          </div>
        </header>

        <main className="flex w-full flex-1 flex-col p-3">{children}</main>
      </div>
    </div>
  );
}
