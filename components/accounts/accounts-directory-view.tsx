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
  UserCircle2,
  X,
} from "lucide-react";
import { RadialProgressRing } from "@/components/dashboard/dashboard-charts";
import { LinkedInIcon } from "@/components/icons/linkedin-icon";
import { useToast } from "@/components/providers/toast-provider";
import {
  Button,
  CardGridSkeleton,
  EmptyState,
  ErrorState,
  PageHeader,
  SegmentedTabs,
  StatusBadge,
} from "@/components/ui";
import {
  apiFetch,
  queryKeys,
  useAccountToday,
  useAdminAccounts,
  useAdminUsers,
  useBootstrap,
  useCreateLinkedInProfile,
  useLinkedInProfiles,
  useSidebarCounts,
} from "@/lib/api/queries";

export type AccountPlatformTab = "all" | "linkedin" | "email" | "whatsapp" | "phone";

const CREATE_PLATFORMS = [
  "linkedin",
  "email",
  "whatsapp",
  "phone",
  "instagram",
  "facebook",
  "other",
] as const;

interface UnifiedAccountCardData {
  id: number;
  name: string;
  platform: string;
  ownerName: string | null;
  active: boolean;
  dailyLimit: number | null;
  weeklyLimit: number | null;
  dailyUsed?: number;
  weeklyUsed?: number;
  leadCount: number;
  headline?: string | null;
}

function PlatformIcon({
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

function AccountCard({
  account,
  isAdmin,
  onToggleActive,
  toggling,
}: {
  account: UnifiedAccountCardData;
  isAdmin: boolean;
  onToggleActive: (acc: UnifiedAccountCardData) => void;
  toggling: boolean;
}) {
  const needsTodayFetch =
    account.dailyUsed === undefined || account.weeklyUsed === undefined;
  const { data: today } = useAccountToday(needsTodayFetch ? account.id : 0);

  const dailyUsed = account.dailyUsed ?? today?.daily_used ?? 0;
  const weeklyUsed = account.weeklyUsed ?? today?.weekly_used ?? 0;
  const dailyLimit = account.dailyLimit ?? today?.daily_limit ?? null;
  const weeklyLimit = account.weeklyLimit ?? today?.weekly_limit ?? null;

  const detailHref =
    account.platform === "linkedin"
      ? `/linkedin/${account.id}`
      : `/accounts/${account.id}`;

  return (
    <article className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs transition-colors hover:border-[var(--border-strong)]">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <Link href={detailHref} className="flex min-w-0 items-center gap-2.5 group">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary)]">
              <PlatformIcon platform={account.platform} />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-[var(--foreground)] group-hover:text-[var(--primary)]">
                {account.name}
              </h3>
              <p className="truncate text-xs capitalize text-[var(--text-secondary)]">
                {account.platform}
                {account.ownerName ? ` · ${account.ownerName}` : ""}
              </p>
            </div>
          </Link>

          {isAdmin ? (
            <button
              type="button"
              disabled={toggling}
              onClick={() => onToggleActive(account)}
              aria-label={`Toggle ${account.name} active status`}
              className="cursor-pointer disabled:opacity-50"
            >
              <StatusBadge
                label={account.active ? "Active" : "Inactive"}
                tone={account.active ? "success" : "neutral"}
              />
            </button>
          ) : (
            <StatusBadge
              label={account.active ? "Active" : "Inactive"}
              tone={account.active ? "success" : "neutral"}
            />
          )}
        </div>

        {account.headline ? (
          <p className="line-clamp-1 text-xs text-[var(--text-secondary)]">
            {account.headline}
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-2 border-y border-[var(--border)] py-3">
          <RadialProgressRing
            value={dailyUsed}
            max={dailyLimit}
            label="Daily"
            tone="cyan"
          />
          <RadialProgressRing
            value={weeklyUsed}
            max={weeklyLimit}
            label="Weekly"
            tone="blue"
          />
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between text-xs">
        <span className="font-medium text-[var(--text-secondary)] tabular-nums">
          {account.leadCount.toLocaleString()} lead
          {account.leadCount === 1 ? "" : "s"}
        </span>
        <Link
          href={detailHref}
          className="inline-flex items-center gap-1 font-medium text-[var(--primary)] hover:underline"
        >
          Open workspace
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}

export function AccountsDirectoryView({
  initialPlatform = "all",
}: {
  initialPlatform?: AccountPlatformTab;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();

  const { data: bootstrap, isLoading: bootstrapLoading } = useBootstrap();
  const { data: counts } = useSidebarCounts();

  const role = bootstrap?.user.role;
  const isAdmin = role === "admin";
  const isMarketing = role === "marketing";

  // Admin gets full directory; Manager & Marketing use bootstrap + LinkedIn profiles (no 403)
  const {
    data: adminAccountsData,
    isLoading: adminAccountsLoading,
    error: adminAccountsError,
    refetch: refetchAdminAccounts,
  } = useAdminAccounts(isAdmin);
  const { data: usersData } = useAdminUsers(isAdmin);
  const {
    data: linkedinData,
    isLoading: linkedinLoading,
    error: linkedinError,
    refetch: refetchLinkedin,
  } = useLinkedInProfiles();
  const createLinkedinMutation = useCreateLinkedInProfile();

  const [platform, setPlatform] = useState<AccountPlatformTab>(initialPlatform);
  const [search, setSearch] = useState("");
  const [togglingId, setTogglingId] = useState<number | null>(null);

  // Create Account Modal (Admin only)
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPlatform, setNewPlatform] =
    useState<(typeof CREATE_PLATFORMS)[number]>("linkedin");
  const [newOwnerId, setNewOwnerId] = useState("");
  const [newDailyLimit, setNewDailyLimit] = useState("");
  const [newWeeklyLimit, setNewWeeklyLimit] = useState("");
  const [newProfileUrl, setNewProfileUrl] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const usersById = useMemo(() => {
    const m = new Map<number, string>();
    for (const u of usersData?.items ?? []) m.set(u.id, u.name);
    return m;
  }, [usersData?.items]);

  const linkedinById = useMemo(() => {
    const m = new Map<number, (NonNullable<typeof linkedinData>["items"])[number]>();
    for (const p of linkedinData?.items ?? []) m.set(p.id, p);
    return m;
  }, [linkedinData]);

  const unifiedAccounts = useMemo<UnifiedAccountCardData[]>(() => {
    const byAccount = counts?.by_account;
    if (isAdmin && adminAccountsData?.items) {
      return adminAccountsData.items.map((acc) => {
        const li = linkedinById.get(acc.id);
        return {
          id: acc.id,
          name: acc.name,
          platform: acc.platform,
          ownerName:
            li?.owner_name ??
            (acc.owner_user_id ? (usersById.get(acc.owner_user_id) ?? null) : null),
          active: acc.active,
          dailyLimit: acc.daily_request_limit,
          weeklyLimit: acc.weekly_request_limit,
          dailyUsed: li?.daily_used,
          weeklyUsed: li?.weekly_used,
          leadCount: li?.leads_count ?? byAccount?.[String(acc.id)] ?? 0,
          headline: li?.headline ?? null,
        };
      });
    }

    // Manager & Marketing: merge bootstrap.accounts with rich LinkedIn metadata
    const base = bootstrap?.accounts ?? [];
    return base.map((acc) => {
      const li = linkedinById.get(acc.id);
      return {
        id: acc.id,
        name: acc.name,
        platform: acc.platform,
        ownerName: li?.owner_name ?? null,
        active: li?.active ?? true,
        dailyLimit: acc.daily_request_limit,
        weeklyLimit: acc.weekly_request_limit,
        dailyUsed: li?.daily_used,
        weeklyUsed: li?.weekly_used,
        leadCount: li?.leads_count ?? byAccount?.[String(acc.id)] ?? 0,
        headline: li?.headline ?? null,
      };
    });
  }, [
    isAdmin,
    adminAccountsData,
    bootstrap,
    linkedinById,
    usersById,
    counts,
  ]);

  const platformCounts = useMemo(() => {
    const map: Record<AccountPlatformTab, number> = {
      all: unifiedAccounts.length,
      linkedin: 0,
      email: 0,
      whatsapp: 0,
      phone: 0,
    };
    for (const a of unifiedAccounts) {
      if (
        a.platform === "linkedin" ||
        a.platform === "email" ||
        a.platform === "whatsapp" ||
        a.platform === "phone"
      ) {
        map[a.platform] += 1;
      }
    }
    return map;
  }, [unifiedAccounts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedAccounts.filter((acc) => {
      if (platform !== "all" && acc.platform !== platform) return false;
      if (!q) return true;
      return (
        acc.name.toLowerCase().includes(q) ||
        acc.platform.toLowerCase().includes(q) ||
        (acc.ownerName ?? "").toLowerCase().includes(q)
      );
    });
  }, [unifiedAccounts, platform, search]);

  async function handleToggleActive(acc: UnifiedAccountCardData) {
    if (!isAdmin) return;
    setTogglingId(acc.id);
    try {
      await apiFetch(`/api/v1/accounts/${acc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: !acc.active }),
      });
      toast.success(
        `${acc.name} marked ${acc.active ? "inactive" : "active"}.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["admin", "accounts"] });
      void queryClient.invalidateQueries({ queryKey: ["linkedin-profiles"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update account.");
    } finally {
      setTogglingId(null);
    }
  }

  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) {
      setCreateError("Account name is required.");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      if (newPlatform === "linkedin") {
        await createLinkedinMutation.mutateAsync({
          name: newName.trim(),
          profile_url: newProfileUrl.trim() || null,
          daily_request_limit: /^\d+$/.test(newDailyLimit)
            ? Number(newDailyLimit)
            : null,
          weekly_request_limit: /^\d+$/.test(newWeeklyLimit)
            ? Number(newWeeklyLimit)
            : null,
          owner_user_id: /^\d+$/.test(newOwnerId) ? Number(newOwnerId) : null,
        });
      } else {
        await apiFetch("/api/v1/accounts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: newName.trim(),
            platform: newPlatform,
            owner_user_id: /^\d+$/.test(newOwnerId) ? Number(newOwnerId) : null,
            daily_request_limit: /^\d+$/.test(newDailyLimit)
              ? Number(newDailyLimit)
              : null,
            weekly_request_limit: /^\d+$/.test(newWeeklyLimit)
              ? Number(newWeeklyLimit)
              : null,
          }),
        });
      }
      toast.success(`Created account "${newName.trim()}".`);
      setNewName("");
      setNewOwnerId("");
      setNewDailyLimit("");
      setNewWeeklyLimit("");
      setNewProfileUrl("");
      setShowCreateModal(false);
      void queryClient.invalidateQueries({ queryKey: ["admin", "accounts"] });
      void queryClient.invalidateQueries({ queryKey: ["linkedin-profiles"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Failed to create account.",
      );
    } finally {
      setCreating(false);
    }
  }

  const isLoading =
    bootstrapLoading || linkedinLoading || (isAdmin && adminAccountsLoading);
  const error = (isAdmin ? adminAccountsError : null) ?? linkedinError;

  return (
    <div className="w-full space-y-5">
      <PageHeader
        title="Accounts"
        description={
          isMarketing
            ? "Outreach accounts assigned to you."
            : "All outreach accounts and LinkedIn profiles in one place, with live daily and weekly capacity."
        }
        actions={
          isAdmin ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                setCreateError(null);
                setShowCreateModal(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Account
            </Button>
          ) : null
        }
      />

      {/* Platform filter tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="Filter accounts by platform"
          value={platform}
          onChange={setPlatform}
          options={[
            { value: "all", label: "All", count: platformCounts.all },
            { value: "linkedin", label: "LinkedIn", count: platformCounts.linkedin },
            { value: "email", label: "Email", count: platformCounts.email },
            { value: "whatsapp", label: "WhatsApp", count: platformCounts.whatsapp },
            { value: "phone", label: "Phone", count: platformCounts.phone },
          ]}
        />

        <div className="relative w-full max-w-xs">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter accounts…"
            aria-label="Filter accounts"
            className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] pr-3 pl-9 text-sm text-[var(--foreground)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
          />
        </div>
      </div>

      {/* Card Grid */}
      {error ? (
        <ErrorState
          message={error.message}
          onRetry={() => {
            void refetchLinkedin();
            if (isAdmin) void refetchAdminAccounts();
          }}
        />
      ) : isLoading ? (
        <CardGridSkeleton count={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<UserCircle2 className="h-5 w-5" />}
          title="No accounts found"
          description={
            search
              ? "Try clearing your search filter."
              : "No accounts are configured for this platform yet."
          }
          action={
            isAdmin ? (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setShowCreateModal(true)}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Account
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((acc) => (
            <AccountCard
              key={acc.id}
              account={acc}
              isAdmin={isAdmin}
              toggling={togglingId === acc.id}
              onToggleActive={(a) => void handleToggleActive(a)}
            />
          ))}
        </div>
      )}

      {/* Admin Create Account Modal */}
      {showCreateModal && isAdmin ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-account-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creating) setShowCreateModal(false);
          }}
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2
                id="create-account-title"
                className="text-base font-semibold text-[var(--foreground)]"
              >
                Add outreach account
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowCreateModal(false)}
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateAccount} className="mt-4 space-y-3 text-xs">
              {createError ? (
                <p
                  role="alert"
                  className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-[var(--status-danger-fg)]"
                >
                  {createError}
                </p>
              ) : null}

              <label className="block space-y-1">
                <span className="text-[var(--text-secondary)]">Account name</span>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Wahaj LinkedIn"
                  className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[var(--text-secondary)]">Platform</span>
                  <select
                    value={newPlatform}
                    onChange={(e) =>
                      setNewPlatform(
                        e.target.value as (typeof CREATE_PLATFORMS)[number],
                      )
                    }
                    className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-sm capitalize text-[var(--foreground)]"
                  >
                    {CREATE_PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[var(--text-secondary)]">Owner</span>
                  <select
                    value={newOwnerId}
                    onChange={(e) => setNewOwnerId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-sm text-[var(--foreground)]"
                  >
                    <option value="">Unassigned</option>
                    {(usersData?.items ?? [])
                      .filter((u) => u.active)
                      .map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                  </select>
                </label>
              </div>

              {newPlatform === "linkedin" ? (
                <label className="block space-y-1">
                  <span className="text-[var(--text-secondary)]">
                    LinkedIn URL (optional)
                  </span>
                  <input
                    type="url"
                    value={newProfileUrl}
                    onChange={(e) => setNewProfileUrl(e.target.value)}
                    placeholder="https://www.linkedin.com/in/…"
                    className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                  />
                </label>
              ) : null}

              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-[var(--text-secondary)]">Daily limit</span>
                  <input
                    type="number"
                    min={1}
                    value={newDailyLimit}
                    onChange={(e) => setNewDailyLimit(e.target.value)}
                    placeholder="25"
                    className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[var(--text-secondary)]">Weekly limit</span>
                  <input
                    type="number"
                    min={1}
                    value={newWeeklyLimit}
                    onChange={(e) => setNewWeeklyLimit(e.target.value)}
                    placeholder="100"
                    className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={creating}
                >
                  {creating ? "Creating…" : "Create account"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
