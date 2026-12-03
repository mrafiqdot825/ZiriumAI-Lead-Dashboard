"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  ChevronDown,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sun,
  Upload,
  UserCircle2,
  Users,
  X,
} from "lucide-react";
import { CommandPalette } from "@/components/shell/command-palette";
import { FloatingChatDrawer } from "@/components/shell/floating-chat-drawer";
import {
  canRoleAccessPath,
  canRoleAccessSettings,
  getNavItemsForRole,
  getPageTitleForPath,
  type PrimaryNavKey,
} from "@/components/shell/nav-config";
import {
  isRouteActive,
  useSidebarSeen,
} from "@/components/shell/use-sidebar-seen";
import { useTheme } from "@/components/providers/theme-provider";
import { AccessDeniedState, DropdownMenu, DropdownMenuItem } from "@/components/ui";
import { useBootstrap, useSidebarCounts } from "@/lib/api/queries";
import type { SessionUser } from "@/lib/auth/types";

function NavIcon({
  navKey,
  className = "h-4 w-4 shrink-0",
}: {
  navKey: PrimaryNavKey;
  className?: string;
}) {
  switch (navKey) {
    case "today":
      return <Sun className={className} aria-hidden="true" />;
    case "leads":
      return <Users className={className} aria-hidden="true" />;
    case "import":
      return <Upload className={className} aria-hidden="true" />;
    case "accounts":
      return <UserCircle2 className={className} aria-hidden="true" />;
    case "insights":
      return <BarChart3 className={className} aria-hidden="true" />;
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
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
  const { theme, toggleTheme } = useTheme();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    initialSidebarCollapsed,
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  // Global Cmd/Ctrl + K shortcut for command palette
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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

  const repliedCount = statuses
    .filter((s) => s.code === "replied")
    .reduce((sum, s) => sum + (counts?.by_status[String(s.id)] ?? 0), 0);

  const todayActionTotal =
    repliedCount +
    (counts?.follow_ups_due ?? 0) +
    (counts?.drafts_due_today ?? 0);

  const reviewTotal =
    (counts?.open_duplicates ?? 0) + (counts?.needs_review_leads ?? 0);

  const leadsTrackedTotal = (counts?.total_leads ?? 0) + reviewTotal;
  const totalAccountsCount =
    counts?.accounts_count ?? bootstrap?.accounts.length ?? 0;
  const pendingStagedUploads = counts?.pending_staged_uploads ?? 0;

  const currentCounts = useMemo(
    () => ({
      "/": todayActionTotal,
      "/leads": leadsTrackedTotal,
      "/upload": pendingStagedUploads,
      "/accounts": totalAccountsCount,
    }),
    [
      todayActionTotal,
      leadsTrackedTotal,
      pendingStagedUploads,
      totalAccountsCount,
    ],
  );

  const countsReady = Boolean(counts && bootstrap);
  const { getBadgeCount, markTabSeen } = useSidebarSeen(
    user.id,
    pathname,
    currentCounts,
    countsReady,
  );

  const navItems = useMemo(() => getNavItemsForRole(user.role), [user.role]);
  const unreadChat =
    isRouteActive("/chat", pathname) || chatOpen ? 0 : (counts?.unread_chat ?? 0);

  const pageTitle = getPageTitleForPath(pathname);
  const hasRouteAccess = canRoleAccessPath(user.role, pathname);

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

  function renderSidebarContent(compact: boolean) {
    return (
      <div className="flex h-full flex-col justify-between bg-[var(--surface)] text-[var(--foreground)]">
        <div className={`flex flex-1 flex-col gap-6 ${compact ? "px-2" : "px-3"} py-4`}>
          {/* Brand header */}
          <div
            className={`flex items-center ${
              compact ? "flex-col gap-2" : "justify-between px-1.5"
            }`}
          >
            <Link
              href="/"
              title="ZiriumAI Lead Dashboard"
              className="flex items-center gap-2.5"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-white p-1 shadow-xs">
                <Image
                  src="/images/zirium-mark.jpg"
                  alt="Zirium logo"
                  width={24}
                  height={28}
                  className="h-full w-auto object-contain"
                  priority
                />
              </span>
              {compact ? null : (
                <div className="leading-tight">
                  <span className="block text-sm font-semibold tracking-tight text-[var(--foreground)]">
                    ZiriumAI
                  </span>
                  <span className="block text-[11px] text-[var(--text-secondary)]">
                    Lead Dashboard
                  </span>
                </div>
              )}
            </Link>

            <button
              type="button"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-expanded={!sidebarCollapsed}
              title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={toggleSidebarCollapsed}
              className="hidden h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)] lg:inline-flex"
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
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)] lg:hidden"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Primary navigation (<= 5 items) */}
          <nav aria-label="Primary navigation" className="space-y-1">
            {navItems.map((item) => {
              const active = isRouteActive(item.href, pathname);
              const badge = item.hasBadge ? getBadgeCount(item.href) : 0;
              const hasBadge = badge > 0;
              const compactBadgeText = badge > 99 ? "99+" : String(badge);

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={
                    compact
                      ? hasBadge
                        ? `${item.label} (${badge})`
                        : item.label
                      : undefined
                  }
                  onClick={() => {
                    if (item.hasBadge) markTabSeen(item.href);
                    setMobileOpen(false);
                  }}
                  aria-current={active ? "page" : undefined}
                  className={`relative flex items-center ${
                    compact ? "justify-center px-2" : "justify-between px-3"
                  } rounded-xl py-2 text-sm font-medium transition-colors ${
                    active
                      ? "bg-[var(--primary-soft)] font-semibold text-[var(--primary)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <NavIcon navKey={item.key} />
                    {compact ? null : <span className="truncate">{item.label}</span>}
                  </span>

                  {!compact && hasBadge ? (
                    <span className="rounded-full bg-[var(--primary)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                      {compactBadgeText}
                    </span>
                  ) : null}

                  {compact && hasBadge ? (
                    <span
                      aria-label={`${badge} unseen notifications`}
                      className="absolute top-0.5 right-0.5 min-w-[16px] rounded-full bg-[var(--primary)] px-1 py-0.5 text-center text-[10px] leading-none font-semibold text-white ring-2 ring-[var(--surface)]"
                    >
                      {compactBadgeText}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Subtle keyboard shortcut hint in sidebar footer */}
        {compact ? null : (
          <div className="border-t border-[var(--border)] p-3">
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                setPaletteOpen(true);
              }}
              className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-2 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--foreground)]"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                Quick search
              </span>
              <kbd className="rounded border border-[var(--border)] bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                ⌘K
              </kbd>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-screen w-full bg-[var(--background)] text-[var(--foreground)]">
      {/* Desktop / tablet sidebar (collapses to icon rail on md, expandable on lg) */}
      <aside
        className={`relative hidden shrink-0 border-r border-[var(--border)] transition-[width] duration-200 md:block ${
          sidebarCollapsed ? "md:w-16" : "md:w-16 lg:w-60"
        }`}
      >
        <div className="sticky top-0 h-screen">
          <div className="hidden h-full lg:block">
            {renderSidebarContent(sidebarCollapsed)}
          </div>
          <div className="block h-full lg:hidden">
            {renderSidebarContent(true)}
          </div>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-64 max-w-[82vw] border-r border-[var(--border)] shadow-xl">
            {renderSidebarContent(false)}
          </aside>
        </div>
      ) : null}

      {/* Main content column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)]/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--foreground)] hover:bg-[var(--surface-secondary)] md:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <span className="truncate text-sm font-semibold text-[var(--foreground)]">
              {pageTitle}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Quick search trigger */}
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command palette"
              className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--foreground)]"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Search or jump…</span>
              <kbd className="hidden rounded border border-[var(--border)] bg-[var(--surface)] px-1 py-0.5 font-mono text-[10px] text-[var(--text-muted)] sm:inline">
                ⌘K
              </kbd>
            </button>

            {/* User Avatar Menu (Settings for Admin, Theme toggle, Sign out) */}
            <DropdownMenu
              align="right"
              className="w-56"
              trigger={({ toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-label="Open user menu"
                  className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] pr-2 pl-1 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-[var(--surface-secondary)]"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--primary-soft)] text-[11px] font-semibold text-[var(--primary)]">
                    {getInitials(user.name)}
                  </span>
                  <span className="hidden max-w-28 truncate sm:inline">
                    {user.name}
                  </span>
                  <ChevronDown
                    className="h-3.5 w-3.5 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                </button>
              )}
            >
              {({ close }) => (
                <div className="space-y-1">
                  <div className="border-b border-[var(--border)] px-2.5 py-2">
                    <p className="truncate text-xs font-semibold text-[var(--foreground)]">
                      {user.name}
                    </p>
                    <p className="truncate text-[11px] capitalize text-[var(--text-secondary)]">
                      {user.role}
                      {bootstrap?.timezone ? ` · ${bootstrap.timezone}` : ""}
                    </p>
                  </div>

                  <DropdownMenuItem
                    onClick={() => {
                      toggleTheme();
                      close();
                    }}
                  >
                    {theme === "dark" ? (
                      <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                  </DropdownMenuItem>

                  {canRoleAccessSettings(user.role) ? (
                    <DropdownMenuItem
                      onClick={() => {
                        close();
                        router.push("/settings");
                      }}
                    >
                      <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                      Workspace settings
                    </DropdownMenuItem>
                  ) : null}

                  <div className="border-t border-[var(--border)] pt-1">
                    <DropdownMenuItem
                      destructive
                      disabled={signingOut}
                      onClick={() => {
                        close();
                        void handleSignOut();
                      }}
                    >
                      <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                      {signingOut ? "Signing out…" : "Sign out"}
                    </DropdownMenuItem>
                  </div>
                </div>
              )}
            </DropdownMenu>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col px-4 py-5 sm:px-6 sm:py-6">
          {hasRouteAccess ? children : <AccessDeniedState />}
        </main>
      </div>

      {/* Global Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        role={user.role}
        onOpenChat={() => setChatOpen(true)}
      />

      {/* Global Floating Team Chat */}
      <FloatingChatDrawer
        open={chatOpen}
        onOpenChange={setChatOpen}
        unreadCount={unreadChat}
        hideButton={isRouteActive("/chat", pathname)}
      />
    </div>
  );
}
