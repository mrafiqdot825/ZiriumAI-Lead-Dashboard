"use client";

import { useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Globe,
  Mail,
  MessageCircle,
  Phone,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  UserCircle2,
  Users,
  X,
} from "lucide-react";
import { LinkedInIcon } from "@/components/icons/linkedin-icon";
import { useToast } from "@/components/providers/toast-provider";
import {
  apiFetch,
  queryKeys,
  useAdminAccounts,
  useAdminUsers,
  useBootstrap,
  useSidebarCounts,
} from "@/lib/api/queries";
import type { AdminAccountItem } from "@/lib/api/types";

const PLATFORMS = [
  "linkedin",
  "email",
  "whatsapp",
  "phone",
  "instagram",
  "facebook",
  "other",
] as const;

type PlatformFilter = "all" | (typeof PLATFORMS)[number];
type StatusFilter = "all" | "active" | "inactive";

function PlatformBadgeIcon({
  platform,
  className = "h-4 w-4",
}: {
  platform: string;
  className?: string;
}) {
  switch (platform) {
    case "linkedin":
      return <LinkedInIcon className={className} aria-hidden="true" />;
    case "email":
      return <Mail className={className} aria-hidden="true" />;
    case "whatsapp":
      return <MessageCircle className={className} aria-hidden="true" />;
    case "phone":
      return <Phone className={className} aria-hidden="true" />;
    default:
      return <Globe className={className} aria-hidden="true" />;
  }
}

function platformAccent(platform: string): string {
  switch (platform) {
    case "linkedin":
      return "bg-[#0A66C2]/10 text-[#0A66C2]";
    case "email":
      return "bg-cyan-50 text-brand-cyan-deep";
    case "whatsapp":
      return "bg-emerald-50 text-emerald-700";
    case "phone":
      return "bg-indigo-50 text-indigo-700";
    default:
      return "bg-slate-100 text-slate-700";
  }
}

export function AccountsDirectoryView() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data: bootstrap, isLoading: bootstrapLoading } = useBootstrap();
  const { data: counts } = useSidebarCounts();

  const isAdmin = bootstrap?.user.role === "admin";
  const { data: accountsData, isLoading: accountsLoading } = useAdminAccounts(isAdmin);
  const { data: usersData } = useAdminUsers(isAdmin);

  const [search, setSearch] = useState("");
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  // Create Account Modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPlatform, setNewPlatform] = useState<(typeof PLATFORMS)[number]>("linkedin");
  const [newOwnerId, setNewOwnerId] = useState<string>("");
  const [newDailyLimit, setNewDailyLimit] = useState("");
  const [newWeeklyLimit, setNewWeeklyLimit] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const usersById = useMemo(() => {
    const map = new Map<number, { name: string; email: string; role: string; active: boolean }>();
    for (const u of usersData?.items ?? []) {
      map.set(u.id, { name: u.name, email: u.email, role: u.role, active: u.active });
    }
    return map;
  }, [usersData?.items]);

  const activeUsers = useMemo(
    () => (usersData?.items ?? []).filter((u) => u.active),
    [usersData?.items],
  );

  const accounts = useMemo(() => accountsData?.items ?? [], [accountsData?.items]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (platformFilter !== "all" && acc.platform !== platformFilter) return false;
      if (statusFilter === "active" && !acc.active) return false;
      if (statusFilter === "inactive" && acc.active) return false;
      if (!q) return true;
      const ownerName = acc.owner_user_id ? (usersById.get(acc.owner_user_id)?.name ?? "") : "";
      const memberNames = acc.member_user_ids
        .map((uid) => usersById.get(uid)?.name ?? "")
        .join(" ");
      return (
        acc.name.toLowerCase().includes(q) ||
        acc.platform.toLowerCase().includes(q) ||
        ownerName.toLowerCase().includes(q) ||
        memberNames.toLowerCase().includes(q)
      );
    });
  }, [accounts, platformFilter, statusFilter, search, usersById]);

  const stats = useMemo(() => {
    const total = accounts.length;
    const active = accounts.filter((a) => a.active).length;
    const linkedin = accounts.filter((a) => a.platform === "linkedin").length;
    const totalLeads = accounts.reduce(
      (sum, acc) => sum + (counts?.by_account[String(acc.id)] ?? 0),
      0,
    );
    return { total, active, linkedin, totalLeads };
  }, [accounts, counts?.by_account]);

  async function handleCreateAccount(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!newName.trim()) {
      setCreateError("Account name is required.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      await apiFetch("/api/v1/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          platform: newPlatform,
          owner_user_id: newOwnerId ? Number(newOwnerId) : null,
          daily_request_limit: newDailyLimit.trim() ? Number(newDailyLimit) : null,
          weekly_request_limit: newWeeklyLimit.trim() ? Number(newWeeklyLimit) : null,
        }),
      });
      toast.success(`Account "${newName.trim()}" created.`);
      setNewName("");
      setNewPlatform("linkedin");
      setNewOwnerId("");
      setNewDailyLimit("");
      setNewWeeklyLimit("");
      setShowCreateModal(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin", "accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["linkedin-profiles"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap }),
        queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts }),
      ]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create account.";
      setCreateError(msg);
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  }

  if (bootstrapLoading) {
    return (
      <div className="p-6 text-sm text-[var(--text-secondary)]">Loading accounts…</div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-white p-6 text-center shadow-xs">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </div>
          <h1 className="text-lg font-semibold text-foreground">Admin Access Required</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Only administrators can view the all-accounts directory.
          </p>
          <Link
            href="/"
            className="mt-4 inline-flex h-9 items-center justify-center rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white transition hover:bg-brand-cyan-deep"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  function getAccountHref(acc: AdminAccountItem) {
    return acc.platform === "linkedin" ? `/linkedin/${acc.id}` : `/accounts/${acc.id}`;
  }

  return (
    <div className="w-full space-y-6 p-4 sm:p-6">
      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-cyan/10 text-brand-cyan-deep">
              <UserCircle2 className="h-5 w-5" aria-hidden="true" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">
              All Accounts
            </h1>
          </div>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Central directory of all outreach accounts across platforms, team assignments, and lead counts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/settings"
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3.5 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--surface-secondary)]"
          >
            <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Manage in Settings
          </Link>
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setShowCreateModal(true);
            }}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-cyan-deep"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            Add Account
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Total Accounts</p>
          <p className="mt-1 text-2xl font-bold text-foreground">{stats.total}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Active Accounts</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{stats.active}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-[var(--text-secondary)]">LinkedIn Accounts</p>
          <p className="mt-1 text-2xl font-bold text-[#0A66C2]">{stats.linkedin}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Leads Across Accounts</p>
          <p className="mt-1 text-2xl font-bold text-brand-cyan-deep">
            {stats.totalLeads.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:max-w-sm">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by account name, platform, or user…"
            className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)]/40 pr-3 pl-9 text-sm text-foreground outline-none focus:border-brand-cyan focus:bg-white"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by platform"
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value as PlatformFilter)}
            className="h-9 rounded-lg border border-[var(--border)] bg-white px-3 text-xs font-medium text-foreground outline-none focus:border-brand-cyan"
          >
            <option value="all">All platforms</option>
            {PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {p.charAt(0).toUpperCase() + p.slice(1)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="h-9 rounded-lg border border-[var(--border)] bg-white px-3 text-xs font-medium text-foreground outline-none focus:border-brand-cyan"
          >
            <option value="all">All statuses</option>
            <option value="active">Active only</option>
            <option value="inactive">Inactive only</option>
          </select>
        </div>
      </div>

      {/* Accounts Grid */}
      {accountsLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-44 animate-pulse rounded-xl border border-[var(--border)] bg-white p-5"
            />
          ))}
        </div>
      ) : filteredAccounts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-white p-10 text-center">
          <UserCircle2 className="mx-auto h-10 w-10 text-[var(--text-secondary)]/50" />
          <p className="mt-2 text-sm font-medium text-foreground">No accounts match your filter</p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Try clearing the search or add a new account.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredAccounts.map((acc) => {
            const leadCount = counts?.by_account[String(acc.id)] ?? 0;
            const owner = acc.owner_user_id ? usersById.get(acc.owner_user_id) : null;
            const members = acc.member_user_ids
              .filter((uid) => uid !== acc.owner_user_id)
              .map((uid) => usersById.get(uid))
              .filter(Boolean);
            const href = getAccountHref(acc);

            return (
              <div
                key={acc.id}
                className="group flex flex-col justify-between rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs transition hover:border-brand-cyan/60 hover:shadow-sm"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${platformAccent(acc.platform)}`}
                      >
                        <PlatformBadgeIcon platform={acc.platform} className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate text-base font-semibold text-foreground">
                          {acc.name}
                        </h2>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-[var(--surface-secondary)] px-2 py-0.5 text-[11px] font-medium capitalize text-[var(--text-secondary)]">
                            {acc.platform}
                          </span>
                          <span
                            className={
                              acc.active
                                ? "rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                                : "rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                            }
                          >
                            {acc.active ? "Active" : "Inactive"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 rounded-lg bg-[var(--surface-secondary)]/70 px-2.5 py-1.5 text-right">
                      <p className="text-lg leading-none font-bold text-foreground">
                        {leadCount.toLocaleString()}
                      </p>
                      <p className="mt-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                        {leadCount === 1 ? "lead" : "leads"}
                      </p>
                    </div>
                  </div>

                  {/* Assigned user(s) */}
                  <div className="space-y-1.5 border-t border-[var(--border)]/70 pt-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[var(--text-secondary)]">Assigned Owner</span>
                      {owner ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                          <span>{owner.name}</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] capitalize text-slate-600">
                            {owner.role}
                          </span>
                        </span>
                      ) : (
                        <span className="text-[var(--text-secondary)]">Unassigned</span>
                      )}
                    </div>

                    {members.length > 0 ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                          <Users className="h-3.5 w-3.5" aria-hidden="true" />
                          Members
                        </span>
                        <span className="truncate font-medium text-foreground">
                          {members.map((m) => m?.name).join(", ")}
                        </span>
                      </div>
                    ) : null}

                    {(acc.daily_request_limit || acc.weekly_request_limit) ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[var(--text-secondary)]">Limits</span>
                        <span className="font-medium text-foreground">
                          {acc.daily_request_limit ? `${acc.daily_request_limit}/day` : "—"}
                          {" · "}
                          {acc.weekly_request_limit ? `${acc.weekly_request_limit}/wk` : "—"}
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>

                {/* Card footer */}
                <div className="mt-4 flex items-center justify-between border-t border-[var(--border)]/70 pt-3">
                  <Link
                    href={href}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-cyan-deep transition hover:text-brand-cyan"
                  >
                    Open Account &amp; Leads
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                  <Link
                    href="/settings"
                    className="text-xs font-medium text-[var(--text-secondary)] hover:text-foreground"
                  >
                    Edit
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Account Modal */}
      {showCreateModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-account-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h2 id="create-account-title" className="text-lg font-semibold text-foreground">
                Add New Account
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAccount} className="mt-4 space-y-4">
              {createError ? (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {createError}
                </p>
              ) : null}

              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Account Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Hamza LinkedIn or Sales Email"
                  className="h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm outline-none focus:border-brand-cyan"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Platform
                </label>
                <select
                  value={newPlatform}
                  onChange={(e) => setNewPlatform(e.target.value as (typeof PLATFORMS)[number])}
                  className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-sm capitalize outline-none focus:border-brand-cyan"
                >
                  {PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {p.charAt(0).toUpperCase() + p.slice(1)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-foreground">
                  Assign to User (from Settings)
                </label>
                <select
                  value={newOwnerId}
                  onChange={(e) => setNewOwnerId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-sm outline-none focus:border-brand-cyan"
                >
                  <option value="">Unassigned</option>
                  {activeUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role}) — {u.email}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-foreground">
                    Daily Limit (optional)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={newDailyLimit}
                    onChange={(e) => setNewDailyLimit(e.target.value)}
                    placeholder="e.g. 25"
                    className="h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm outline-none focus:border-brand-cyan"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-foreground">
                    Weekly Limit (optional)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={newWeeklyLimit}
                    onChange={(e) => setNewWeeklyLimit(e.target.value)}
                    placeholder="e.g. 100"
                    className="h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm outline-none focus:border-brand-cyan"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] pt-3">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="h-9 rounded-lg border border-[var(--border)] px-4 text-xs font-semibold text-foreground hover:bg-[var(--surface-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="h-9 rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-60"
                >
                  {creating ? "Creating…" : "Create Account"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
