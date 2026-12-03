"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BarChart3,
  Clock,
  FolderOpen,
  MessageSquare,
  Plus,
  Search,
  Settings,
  Sun,
  Upload,
  UserCircle2,
  Users,
  X,
} from "lucide-react";
import {
  canRoleAccessSettings,
  getNavItemsForRole,
} from "@/components/shell/nav-config";
import { useBootstrap, useLeadSearch } from "@/lib/api/queries";
import type { UserRole } from "@/lib/auth/types";

const RECENT_LEADS_KEY = "ld_recent_leads_v1";

export interface RecentLeadEntry {
  id: number;
  display_name: string;
  company_name?: string | null;
}

export function recordRecentLead(entry: RecentLeadEntry) {
  if (typeof window === "undefined") return;
  try {
    const raw = window.localStorage.getItem(RECENT_LEADS_KEY);
    const prev = raw ? (JSON.parse(raw) as RecentLeadEntry[]) : [];
    const filtered = prev.filter((item) => item.id !== entry.id);
    const next = [entry, ...filtered].slice(0, 6);
    window.localStorage.setItem(RECENT_LEADS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

function readRecentLeads(): RecentLeadEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_LEADS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as RecentLeadEntry[]) : [];
  } catch {
    return [];
  }
}

interface PaletteItem {
  id: string;
  group: "Actions" | "Pages" | "Source Lists" | "Recent" | "Leads";
  label: string;
  subtitle?: string;
  href?: string;
  onSelect?: () => void;
  icon: "today" | "leads" | "import" | "accounts" | "insights" | "settings" | "chat" | "plus" | "list" | "recent";
}

export function CommandPalette(props: {
  open: boolean;
  onClose: () => void;
  role: UserRole;
  onOpenChat: () => void;
}) {
  if (!props.open) return null;
  return <CommandPaletteDialog {...props} />;
}

function CommandPaletteDialog({
  onClose,
  role,
  onOpenChat,
}: {
  open: boolean;
  onClose: () => void;
  role: UserRole;
  onOpenChat: () => void;
}) {
  const router = useRouter();
  const { data: bootstrap } = useBootstrap();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const { data: searchResults, isFetching: searching } = useLeadSearch(query);

  const recentLeads = useMemo(() => readRecentLeads(), []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    // Quick actions
    const canAddLead =
      role !== "marketing" || (bootstrap?.accounts.length ?? 0) > 0;
    if (canAddLead) {
      list.push({
        id: "action-add-lead",
        group: "Actions",
        label: "Create new lead",
        subtitle: "Open Add Lead dialog on Leads",
        href: "/leads?add=1",
        icon: "plus",
      });
    }
    list.push({
      id: "action-chat",
      group: "Actions",
      label: "Open Team Chat",
      subtitle: "Toggle floating team chat panel",
      onSelect: () => {
        onClose();
        onOpenChat();
      },
      icon: "chat",
    });

    // Role-visible pages
    for (const nav of getNavItemsForRole(role)) {
      list.push({
        id: `nav-${nav.key}`,
        group: "Pages",
        label: nav.label,
        subtitle: nav.description,
        href: nav.href,
        icon: nav.key,
      });
    }

    if (canRoleAccessSettings(role)) {
      list.push({
        id: "nav-settings",
        group: "Pages",
        label: "Settings",
        subtitle: "Users, accounts, statuses, templates, rules, and tags",
        href: "/settings",
        icon: "settings",
      });
    }

    // Source lists
    for (const sl of (bootstrap?.source_lists ?? []).slice(0, 8)) {
      list.push({
        id: `list-${sl.id}`,
        group: "Source Lists",
        label: sl.name,
        subtitle: "Source list",
        href: `/lists/${sl.id}`,
        icon: "list",
      });
    }

    // Recent leads (when no search query)
    if (!q && recentLeads.length > 0) {
      for (const recent of recentLeads) {
        list.push({
          id: `recent-${recent.id}`,
          group: "Recent",
          label: recent.display_name,
          subtitle: recent.company_name ?? `Lead #${recent.id}`,
          href: `/leads/${recent.id}`,
          icon: "recent",
        });
      }
    }

    const filteredStatic = q
      ? list.filter(
          (item) =>
            item.label.toLowerCase().includes(q) ||
            (item.subtitle ?? "").toLowerCase().includes(q),
        )
      : list;

    // Live lead search results
    const leadHits: PaletteItem[] = (searchResults?.items ?? []).map((lead) => ({
      id: `lead-${lead.id}`,
      group: "Leads",
      label: lead.display_name,
      subtitle: [lead.company_name, lead.primary_email, lead.overall_status_label]
        .filter(Boolean)
        .join(" · "),
      href: `/leads/${lead.id}`,
      icon: "leads",
    }));

    return [...leadHits, ...filteredStatic];
  }, [bootstrap, onClose, onOpenChat, query, recentLeads, role, searchResults]);

  const clampedIndex = items.length > 0 ? Math.min(activeIndex, items.length - 1) : 0;

  function selectItem(item: PaletteItem) {
    if (item.onSelect) {
      item.onSelect();
      return;
    }
    if (item.href) {
      onClose();
      router.push(item.href);
    }
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (items.length > 0 ? (prev + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) =>
          items.length > 0 ? (prev - 1 + items.length) % items.length : 0,
        );
      } else if (e.key === "Enter" && items[clampedIndex]) {
        e.preventDefault();
        selectItem(items[clampedIndex]);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  function renderIcon(kind: PaletteItem["icon"]) {
    const cls = "h-4 w-4 shrink-0 text-[var(--text-secondary)]";
    switch (kind) {
      case "today":
        return <Sun className={cls} aria-hidden="true" />;
      case "leads":
        return <Users className={cls} aria-hidden="true" />;
      case "import":
        return <Upload className={cls} aria-hidden="true" />;
      case "accounts":
        return <UserCircle2 className={cls} aria-hidden="true" />;
      case "insights":
        return <BarChart3 className={cls} aria-hidden="true" />;
      case "settings":
        return <Settings className={cls} aria-hidden="true" />;
      case "chat":
        return <MessageSquare className={cls} aria-hidden="true" />;
      case "plus":
        return <Plus className={cls} aria-hidden="true" />;
      case "list":
        return <FolderOpen className={cls} aria-hidden="true" />;
      case "recent":
        return <Clock className={cls} aria-hidden="true" />;
    }
  }

  const groups = Array.from(new Set(items.map((i) => i.group)));

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/50 px-4 pt-[12vh] backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-3.5 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Search leads (3+ chars), jump to a page, or run an action…"
            aria-label="Search leads or commands"
            className="w-full bg-transparent text-sm text-[var(--foreground)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          {searching ? (
            <span className="text-xs text-[var(--text-muted)]">Searching…</span>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="px-3 py-8 text-center text-sm text-[var(--text-secondary)]">
              No matching pages or leads found.
            </p>
          ) : (
            groups.map((group) => (
              <div key={group} className="mb-2 last:mb-0">
                <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {group}
                </p>
                <ul className="space-y-0.5">
                  {items
                    .filter((i) => i.group === group)
                    .map((item) => {
                      const idx = items.indexOf(item);
                      const isActive = idx === clampedIndex;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onMouseEnter={() => setActiveIndex(idx)}
                            onClick={() => selectItem(item)}
                            className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors ${
                              isActive
                                ? "bg-[var(--primary-soft)] text-[var(--foreground)]"
                                : "text-[var(--foreground)] hover:bg-[var(--surface-secondary)]"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              {renderIcon(item.icon)}
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-medium">
                                  {item.label}
                                </span>
                                {item.subtitle ? (
                                  <span className="block truncate text-xs text-[var(--text-secondary)]">
                                    {item.subtitle}
                                  </span>
                                ) : null}
                              </span>
                            </span>
                            <ArrowRight
                              className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]"
                              aria-hidden="true"
                            />
                          </button>
                        </li>
                      );
                    })}
                </ul>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--surface-secondary)]/60 px-3.5 py-2 text-[11px] text-[var(--text-muted)]">
          <span>↑↓ to navigate · ↵ to open</span>
          <span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
