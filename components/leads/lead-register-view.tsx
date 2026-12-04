"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bookmark,
  BookmarkPlus,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Download,
  Inbox,
  MailX,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Users,
  Video,
  X,
} from "lucide-react";
import { AddLeadModal } from "@/components/leads/add-lead-modal";
import { useToast } from "@/components/providers/toast-provider";
import {
  Button,
  buttonClasses,
  DataTableContainer,
  DataTableHeaderRow,
  DropdownMenu,
  EmptyState,
  ErrorState,
  PageHeader,
  StatusBadge,
  TableSkeleton,
} from "@/components/ui";
import {
  buildLeadsSearchParams,
  prefetchLeadDetail,
  useBootstrap,
  useBulkLeads,
  useCreateSavedView,
  useDeleteSavedView,
  useLeadFacets,
  useLeads,
} from "@/lib/api/queries";
import type { LeadListFilters, LeadListRow } from "@/lib/api/types";
import { ALLOWED_CHANNELS, type LeadSort } from "@/lib/leads/filters";

type ColumnKey =
  | "company"
  | "status"
  | "account"
  | "owner"
  | "last_activity"
  | "email"
  | "phone"
  | "country"
  | "follow_up"
  | "flags";

const ALL_COLUMNS: Array<{ key: ColumnKey; label: string }> = [
  { key: "company", label: "Company" },
  { key: "status", label: "Status" },
  { key: "account", label: "Account" },
  { key: "owner", label: "Owner" },
  { key: "last_activity", label: "Last activity" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "country", label: "Country" },
  { key: "follow_up", label: "Next follow-up" },
  { key: "flags", label: "Flags" },
];

// Default 6 columns total: Name (always shown) + 5 below
const DEFAULT_COLUMNS: ColumnKey[] = [
  "company",
  "status",
  "account",
  "owner",
  "last_activity",
];

function formatRelativeDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

interface LeadRegisterViewProps {
  title: string;
  subtitle?: string;
  hideHeader?: boolean;
  lockedAccountId?: number;
  lockedSourceListId?: number;
  initialViewId?: number;
  initialAddOpen?: boolean;
}

export function LeadRegisterView({
  title,
  subtitle,
  hideHeader = false,
  lockedAccountId,
  lockedSourceListId,
  initialViewId,
  initialAddOpen = false,
}: LeadRegisterViewProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: bootstrap } = useBootstrap();

  const canWrite = bootstrap?.user.role !== "marketing";
  const canAddLead =
    canWrite ||
    Boolean(
      lockedAccountId &&
        bootstrap?.accounts.some((a) => a.id === lockedAccountId),
    ) ||
    Boolean(
      !lockedAccountId &&
        bootstrap?.user.role === "marketing" &&
        (bootstrap?.accounts.length ?? 0) > 0,
    );

  // Filter & pagination state
  const [statusId, setStatusId] = useState<number | undefined>(undefined);
  const [channel, setChannel] = useState<string>("");
  const [country, setCountry] = useState<string>("");
  const [tag, setTag] = useState<string>("");
  const [sourceListId, setSourceListId] = useState<number | undefined>(undefined);
  const [needsReview, setNeedsReview] = useState<boolean | undefined>(undefined);
  const [doNotContact, setDoNotContact] = useState<boolean | undefined>(undefined);
  const [emailMissing, setEmailMissing] = useState<boolean>(false);
  const [dueBefore, setDueBefore] = useState<string>("");
  const [searchInput, setSearchInput] = useState<string>("");
  const [appliedSearch, setAppliedSearch] = useState<string>("");
  const [sort, setSort] = useState<LeadSort>("-id");
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null]);
  const [pageSize, setPageSize] = useState<number>(25);
  const [activePreset, setActivePreset] = useState<string | null>(null);

  // UI controls
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [visibleColumns, setVisibleColumns] = useState<Set<ColumnKey>>(
    () => new Set<ColumnKey>(DEFAULT_COLUMNS),
  );
  const [showAddModal, setShowAddModal] = useState(initialAddOpen);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkAction, setBulkAction] = useState<string>("");
  const [bulkValue, setBulkValue] = useState<string>("");
  const [savingViewName, setSavingViewName] = useState<string | null>(null);

  const activeSavedView = useMemo(() => {
    if (!initialViewId || !bootstrap?.saved_views) return null;
    return bootstrap.saved_views.find((v) => v.id === initialViewId) ?? null;
  }, [initialViewId, bootstrap]);

  const currentCursor = cursorStack[cursorStack.length - 1] ?? null;

  const filters: LeadListFilters = useMemo(
    () => ({
      account: lockedAccountId,
      source_list: lockedSourceListId ?? sourceListId,
      status: statusId,
      channel: channel || undefined,
      country: country || undefined,
      tag: tag || undefined,
      needs_review: needsReview,
      do_not_contact: doNotContact,
      email_missing: emailMissing || undefined,
      due_before: dueBefore || undefined,
      q: appliedSearch || undefined,
      sort,
      limit: pageSize,
      cursor: currentCursor,
    }),
    [
      lockedAccountId,
      lockedSourceListId,
      sourceListId,
      statusId,
      channel,
      country,
      tag,
      needsReview,
      doNotContact,
      emailMissing,
      dueBefore,
      appliedSearch,
      sort,
      pageSize,
      currentCursor,
    ],
  );

  const { data, isLoading, error, refetch } = useLeads(filters);
  const { data: facets } = useLeadFacets(filters);
  const bulkMutation = useBulkLeads();
  const createViewMutation = useCreateSavedView();
  const deleteViewMutation = useDeleteSavedView();

  const items = useMemo(() => data?.items ?? [], [data?.items]);
  const statuses = useMemo(() => bootstrap?.statuses ?? [], [bootstrap?.statuses]);
  const accounts = useMemo(() => bootstrap?.accounts ?? [], [bootstrap?.accounts]);
  const tags = bootstrap?.tags ?? [];
  const sourceLists = bootstrap?.source_lists ?? [];
  const savedViews = bootstrap?.saved_views ?? [];

  const accountMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const a of accounts) m.set(a.id, a.name);
    return m;
  }, [accounts]);

  const statusKindMap = useMemo(() => {
    const m = new Map<number, string>();
    for (const s of statuses) m.set(s.id, s.kind);
    return m;
  }, [statuses]);

  function resetPagination() {
    setCursorStack([null]);
    setSelectedIds(new Set());
  }

  function clearAllFilters() {
    setStatusId(undefined);
    setChannel("");
    setCountry("");
    setTag("");
    setSourceListId(undefined);
    setNeedsReview(undefined);
    setDoNotContact(undefined);
    setEmailMissing(false);
    setDueBefore("");
    setSearchInput("");
    setAppliedSearch("");
    setActivePreset(null);
    setSort("-id");
    resetPagination();
  }

  function applyPreset(preset: "replied" | "follow_up" | "meetings" | "email_missing") {
    clearAllFilters();
    if (activePreset === preset) return;
    setActivePreset(preset);
    if (preset === "replied") {
      const st = statuses.find((s) => s.code === "replied");
      if (st) setStatusId(st.id);
    } else if (preset === "meetings") {
      const st = statuses.find((s) => s.code === "meeting_agreed");
      if (st) setStatusId(st.id);
    } else if (preset === "follow_up") {
      setDueBefore(new Date().toISOString().slice(0, 10));
      setSort("next_follow_up_on");
    } else if (preset === "email_missing") {
      setEmailMissing(true);
    }
  }

  function applySavedView(filterObj: Record<string, unknown>) {
    clearAllFilters();
    if (typeof filterObj.status === "number") setStatusId(filterObj.status);
    if (typeof filterObj.channel === "string") setChannel(filterObj.channel);
    if (typeof filterObj.country === "string") setCountry(filterObj.country);
    if (typeof filterObj.tag === "string") setTag(filterObj.tag);
    if (typeof filterObj.source_list === "number") setSourceListId(filterObj.source_list);
    if (typeof filterObj.needs_review === "boolean") setNeedsReview(filterObj.needs_review);
    if (typeof filterObj.do_not_contact === "boolean") setDoNotContact(filterObj.do_not_contact);
    if (filterObj.email_missing === true) setEmailMissing(true);
    if (typeof filterObj.due_before === "string") setDueBefore(filterObj.due_before);
    if (typeof filterObj.q === "string") {
      setSearchInput(filterObj.q);
      setAppliedSearch(filterObj.q);
    }
  }

  function toggleColumn(key: ColumnKey) {
    setVisibleColumns((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const allOnPageSelected =
    items.length > 0 && items.every((row) => selectedIds.has(row.id));

  function toggleSelectAll() {
    if (allOnPageSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((r) => r.id)));
    }
  }

  function toggleSelectRow(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleRunBulk() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0 || !bulkAction) return;
    try {
      if (bulkAction === "set_account") {
        await bulkMutation.mutateAsync({
          lead_ids: ids,
          action: "set_account",
          account_id: bulkValue ? Number(bulkValue) : null,
        });
      } else if (bulkAction === "add_tag" && bulkValue.trim()) {
        await bulkMutation.mutateAsync({
          lead_ids: ids,
          action: "add_tag",
          tag: bulkValue.trim().toLowerCase(),
        });
      } else if (bulkAction === "set_status" && bulkValue) {
        await bulkMutation.mutateAsync({
          lead_ids: ids,
          action: "set_channel_status",
          channel: channel || "linkedin",
          status_id: Number(bulkValue),
        });
      } else if (bulkAction === "set_follow_up" && bulkValue) {
        await bulkMutation.mutateAsync({
          lead_ids: ids,
          action: "set_follow_up",
          due_on: bulkValue,
        });
      } else if (bulkAction === "dnc_on" || bulkAction === "dnc_off") {
        await bulkMutation.mutateAsync({
          lead_ids: ids,
          action: "set_do_not_contact",
          do_not_contact: bulkAction === "dnc_on",
        });
      } else {
        return;
      }
      toast.success(`Updated ${ids.length} lead${ids.length === 1 ? "" : "s"}.`);
      setSelectedIds(new Set());
      setBulkAction("");
      setBulkValue("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bulk update failed.");
    }
  }

  async function handleSaveCurrentView() {
    if (!savingViewName || !savingViewName.trim()) return;
    const filterPayload: Record<string, unknown> = {};
    if (statusId !== undefined) filterPayload.status = statusId;
    if (channel) filterPayload.channel = channel;
    if (country) filterPayload.country = country;
    if (tag) filterPayload.tag = tag;
    if (sourceListId !== undefined) filterPayload.source_list = sourceListId;
    if (needsReview !== undefined) filterPayload.needs_review = needsReview;
    if (doNotContact !== undefined) filterPayload.do_not_contact = doNotContact;
    if (emailMissing) filterPayload.email_missing = true;
    if (dueBefore) filterPayload.due_before = dueBefore;
    if (appliedSearch) filterPayload.q = appliedSearch;

    try {
      await createViewMutation.mutateAsync({
        name: savingViewName.trim(),
        filter: filterPayload,
      });
      toast.success(`Saved view "${savingViewName.trim()}".`);
      setSavingViewName(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save view.");
    }
  }

  const activeFilterCount =
    (statusId !== undefined ? 1 : 0) +
    (channel ? 1 : 0) +
    (country ? 1 : 0) +
    (tag ? 1 : 0) +
    (sourceListId !== undefined ? 1 : 0) +
    (doNotContact !== undefined ? 1 : 0) +
    (needsReview !== undefined ? 1 : 0) +
    (emailMissing ? 1 : 0) +
    (dueBefore ? 1 : 0);

  const exportQs = buildLeadsSearchParams({
    ...filters,
    cursor: undefined,
    limit: undefined,
  }).toString();
  const exportHref = `/api/v1/leads/export.csv${exportQs ? `?${exportQs}` : ""}`;

  const cellPad = density === "compact" ? "px-3 py-2" : "px-4 py-3";

  function renderLeadOwner(row: LeadListRow): string {
    if (!row.owner_user_id) return "—";
    if (bootstrap?.user.id === row.owner_user_id) return bootstrap.user.name;
    return `User #${row.owner_user_id}`;
  }

  return (
    <div className="w-full space-y-4">
      {!hideHeader ? (
        <PageHeader
          title={title}
          description={subtitle}
          actions={
            canAddLead ? (
              <Button variant="primary" size="md" onClick={() => setShowAddModal(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add Lead
              </Button>
            ) : null
          }
        />
      ) : null}

      {activeSavedView ? (
        <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--primary-soft)] px-3.5 py-2 text-xs text-[var(--foreground)]">
          <span className="flex items-center gap-2 font-medium">
            <Bookmark className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
            Saved view: {activeSavedView.name}
          </span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => applySavedView(activeSavedView.filter)}
          >
            Apply filters
          </Button>
        </div>
      ) : null}

      {/* Simplified single-row toolbar: Search + 1 Filters popover + Columns + Export + Add Lead */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedSearch(searchInput.trim());
              resetPagination();
            }}
            className="relative flex w-full max-w-sm items-center"
          >
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search name, company, email…"
              aria-label="Search leads"
              className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] pr-8 pl-9 text-sm text-[var(--foreground)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
            />
            {searchInput ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchInput("");
                  setAppliedSearch("");
                  resetPagination();
                }}
                className="absolute right-2 rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--foreground)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </form>

          {/* 1 Filters Popover */}
          <DropdownMenu
            align="left"
            className="w-80 p-3"
            trigger={({ toggle }) => (
              <Button variant="secondary" size="md" onClick={toggle}>
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                Filters
                {activeFilterCount > 0 ? (
                  <span className="rounded-full bg-[var(--primary)] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {activeFilterCount}
                  </span>
                ) : null}
              </Button>
            )}
          >
            {({ close }) => (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--foreground)]">Filter leads</span>
                  {activeFilterCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        clearAllFilters();
                        close();
                      }}
                      className="cursor-pointer text-[var(--primary)] hover:underline"
                    >
                      Reset all
                    </button>
                  ) : null}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">Status</span>
                    <select
                      value={statusId ?? ""}
                      onChange={(e) => {
                        setStatusId(e.target.value ? Number(e.target.value) : undefined);
                        setActivePreset(null);
                        resetPagination();
                      }}
                      className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--foreground)]"
                    >
                      <option value="">All statuses</option>
                      {statuses.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">Channel</span>
                    <select
                      value={channel}
                      onChange={(e) => {
                        setChannel(e.target.value);
                        resetPagination();
                      }}
                      className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 capitalize text-[var(--foreground)]"
                    >
                      <option value="">All channels</option>
                      {ALLOWED_CHANNELS.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">Country</span>
                    <select
                      value={country}
                      onChange={(e) => {
                        setCountry(e.target.value);
                        resetPagination();
                      }}
                      className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--foreground)]"
                    >
                      <option value="">All countries</option>
                      {(facets?.by_country ?? []).map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} ({c.count})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">Tag</span>
                    <select
                      value={tag}
                      onChange={(e) => {
                        setTag(e.target.value);
                        resetPagination();
                      }}
                      className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--foreground)]"
                    >
                      <option value="">All tags</option>
                      {tags.map((t) => (
                        <option key={t.id} value={t.name}>
                          #{t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {!lockedSourceListId && sourceLists.length > 0 ? (
                  <label className="block space-y-1">
                    <span className="text-[var(--text-secondary)]">Source list</span>
                    <select
                      value={sourceListId ?? ""}
                      onChange={(e) => {
                        setSourceListId(e.target.value ? Number(e.target.value) : undefined);
                        resetPagination();
                      }}
                      className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--foreground)]"
                    >
                      <option value="">All source lists</option>
                      {sourceLists.map((sl) => (
                        <option key={sl.id} value={sl.id}>
                          {sl.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">Sort by</span>
                    <select
                      value={sort}
                      onChange={(e) => {
                        setSort(e.target.value as LeadSort);
                        resetPagination();
                      }}
                      className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--foreground)]"
                    >
                      <option value="-id">Newest first</option>
                      <option value="-last_activity_at">Last activity</option>
                      <option value="next_follow_up_on">Follow-up due</option>
                      <option value="full_name_norm">Name A–Z</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[var(--text-secondary)]">Do not contact</span>
                    <select
                      value={doNotContact === undefined ? "" : String(doNotContact)}
                      onChange={(e) => {
                        setDoNotContact(
                          e.target.value === "" ? undefined : e.target.value === "true",
                        );
                        resetPagination();
                      }}
                      className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--foreground)]"
                    >
                      <option value="">Any</option>
                      <option value="false">Exclude DNC</option>
                      <option value="true">Only DNC</option>
                    </select>
                  </label>
                </div>

                {/* Saved views inside Filters popover */}
                <div className="border-t border-[var(--border)] pt-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[var(--foreground)]">Saved views</span>
                    {savingViewName === null ? (
                      <button
                        type="button"
                        onClick={() => setSavingViewName("")}
                        className="inline-flex cursor-pointer items-center gap-1 text-[var(--primary)] hover:underline"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                        Save current
                      </button>
                    ) : null}
                  </div>

                  {savingViewName !== null ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={savingViewName}
                        onChange={(e) => setSavingViewName(e.target.value)}
                        placeholder="View name…"
                        className="h-7 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--foreground)]"
                      />
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={createViewMutation.isPending}
                        onClick={() => void handleSaveCurrentView()}
                      >
                        Save
                      </Button>
                    </div>
                  ) : null}

                  {savedViews.length > 0 ? (
                    <ul className="max-h-28 space-y-1 overflow-y-auto">
                      {savedViews.map((v) => (
                        <li
                          key={v.id}
                          className="flex items-center justify-between rounded-md px-2 py-1 hover:bg-[var(--surface-secondary)]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              applySavedView(v.filter);
                              close();
                            }}
                            className="flex flex-1 cursor-pointer items-center gap-1.5 truncate text-left text-[var(--foreground)]"
                          >
                            <Bookmark className="h-3 w-3 shrink-0 text-[var(--primary)]" />
                            <span className="truncate">{v.name}</span>
                          </button>
                          {v.owner_id === bootstrap?.user.id ? (
                            <button
                              type="button"
                              aria-label={`Delete saved view ${v.name}`}
                              onClick={() => void deleteViewMutation.mutateAsync(v.id)}
                              className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--status-danger-fg)]"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">No saved views yet.</p>
                  )}
                </div>
              </div>
            )}
          </DropdownMenu>

          {/* Columns menu */}
          <DropdownMenu
            align="left"
            className="w-48 p-2"
            trigger={({ toggle }) => (
              <Button variant="secondary" size="md" onClick={toggle}>
                <Columns3 className="h-3.5 w-3.5" aria-hidden="true" />
                Columns
              </Button>
            )}
          >
            {() => (
              <div className="space-y-1 text-xs">
                <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Visible columns
                </p>
                {ALL_COLUMNS.map((col) => {
                  const checked = visibleColumns.has(col.key);
                  return (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => toggleColumn(col.key)}
                      className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-left text-[var(--foreground)] hover:bg-[var(--surface-secondary)]"
                    >
                      <span>{col.label}</span>
                      {checked ? (
                        <Check className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
                <div className="border-t border-[var(--border)] pt-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setDensity((d) => (d === "comfortable" ? "compact" : "comfortable"))
                    }
                    className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2 py-1.5 text-left text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
                  >
                    <span>Density</span>
                    <span className="capitalize font-medium text-[var(--foreground)]">
                      {density}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </DropdownMenu>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <a
            href={exportHref}
            className={buttonClasses({ variant: "secondary", size: "md" })}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </a>

          {hideHeader && canAddLead ? (
            <Button variant="primary" size="md" onClick={() => setShowAddModal(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Lead
            </Button>
          ) : null}
        </div>
      </div>

      {/* Preset filter chips row */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: "replied", label: "Replied", icon: Inbox },
            { key: "follow_up", label: "Follow-up Due", icon: CalendarClock },
            { key: "meetings", label: "Meetings", icon: Video },
            { key: "email_missing", label: "Email Missing", icon: MailX },
          ] as const
        ).map((chip) => {
          const Icon = chip.icon;
          const active = activePreset === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              onClick={() => applyPreset(chip.key)}
              className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                active
                  ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)] hover:text-[var(--foreground)]"
              }`}
            >
              <Icon className="h-3 w-3" aria-hidden="true" />
              {chip.label}
            </button>
          );
        })}

        {activeFilterCount > 0 || appliedSearch ? (
          <button
            type="button"
            onClick={clearAllFilters}
            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--foreground)]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Clear
          </button>
        ) : null}
      </div>

      {/* Contextual Bulk Action Bar (ONLY visible when rows are selected and user can write) */}
      {canWrite && selectedIds.size > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--primary)]/30 bg-[var(--primary-soft)] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 font-semibold text-[var(--foreground)]">
            <span>{selectedIds.size} selected</span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="cursor-pointer font-normal text-[var(--text-secondary)] hover:underline"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Bulk action"
              value={bulkAction}
              onChange={(e) => {
                setBulkAction(e.target.value);
                setBulkValue("");
              }}
              className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--foreground)]"
            >
              <option value="">Choose bulk action…</option>
              <option value="set_status">Set status</option>
              <option value="set_account">Assign account</option>
              <option value="add_tag">Add tag</option>
              <option value="set_follow_up">Schedule follow-up</option>
              <option value="dnc_on">Mark Do Not Contact</option>
              <option value="dnc_off">Clear Do Not Contact</option>
            </select>

            {bulkAction === "set_status" ? (
              <select
                aria-label="Select status"
                value={bulkValue}
                onChange={(e) => setBulkValue(e.target.value)}
                className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--foreground)]"
              >
                <option value="">Select status…</option>
                {statuses.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            ) : null}

            {bulkAction === "set_account" ? (
              <select
                aria-label="Select account"
                value={bulkValue}
                onChange={(e) => setBulkValue(e.target.value)}
                className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--foreground)]"
              >
                <option value="">Unassigned</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.platform})
                  </option>
                ))}
              </select>
            ) : null}

            {bulkAction === "add_tag" ? (
              <input
                type="text"
                value={bulkValue}
                onChange={(e) => setBulkValue(e.target.value)}
                placeholder="Tag name…"
                className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--foreground)]"
              />
            ) : null}

            {bulkAction === "set_follow_up" ? (
              <input
                type="date"
                value={bulkValue}
                onChange={(e) => setBulkValue(e.target.value)}
                className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--foreground)]"
              />
            ) : null}

            <Button
              variant="primary"
              size="sm"
              disabled={!bulkAction || bulkMutation.isPending}
              onClick={() => void handleRunBulk()}
            >
              {bulkMutation.isPending ? "Applying…" : "Apply"}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Table / Cards */}
      {error ? (
        <ErrorState message={error.message} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <TableSkeleton rows={6} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="No leads match these filters"
          description="Try clearing your search or filters, or add a new lead to get started."
          action={
            activeFilterCount > 0 || appliedSearch ? (
              <Button variant="secondary" size="sm" onClick={clearAllFilters}>
                Clear filters
              </Button>
            ) : canAddLead ? (
              <Button variant="primary" size="sm" onClick={() => setShowAddModal(true)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Lead
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          {/* Desktop table */}
          <DataTableContainer className="hidden md:block">
            <table className="w-full border-collapse text-sm">
              <DataTableHeaderRow>
                {canWrite ? (
                  <th className="w-10 px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Select all leads on page"
                      checked={allOnPageSelected}
                      onChange={toggleSelectAll}
                      className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--primary)]"
                    />
                  </th>
                ) : null}
                <th className="px-4 py-2.5 font-medium">Name</th>
                {visibleColumns.has("company") ? (
                  <th className="px-4 py-2.5 font-medium">Company</th>
                ) : null}
                {visibleColumns.has("status") ? (
                  <th className="px-4 py-2.5 font-medium">Status</th>
                ) : null}
                {visibleColumns.has("account") ? (
                  <th className="px-4 py-2.5 font-medium">Account</th>
                ) : null}
                {visibleColumns.has("owner") ? (
                  <th className="px-4 py-2.5 font-medium">Owner</th>
                ) : null}
                {visibleColumns.has("last_activity") ? (
                  <th className="px-4 py-2.5 font-medium">Last activity</th>
                ) : null}
                {visibleColumns.has("email") ? (
                  <th className="px-4 py-2.5 font-medium">Email</th>
                ) : null}
                {visibleColumns.has("phone") ? (
                  <th className="px-4 py-2.5 font-medium">Phone</th>
                ) : null}
                {visibleColumns.has("country") ? (
                  <th className="px-4 py-2.5 font-medium">Country</th>
                ) : null}
                {visibleColumns.has("follow_up") ? (
                  <th className="px-4 py-2.5 font-medium">Next follow-up</th>
                ) : null}
                {visibleColumns.has("flags") ? (
                  <th className="px-4 py-2.5 font-medium">Flags</th>
                ) : null}
              </DataTableHeaderRow>
              <tbody className="divide-y divide-[var(--border)]">
                {items.map((row) => (
                  <tr
                    key={row.id}
                    onMouseEnter={() => prefetchLeadDetail(queryClient, row.id)}
                    onClick={() => router.push(`/leads/${row.id}`)}
                    className="cursor-pointer transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    {canWrite ? (
                      <td
                        className="px-3 py-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.display_name}`}
                          checked={selectedIds.has(row.id)}
                          onChange={() => toggleSelectRow(row.id)}
                          className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--primary)]"
                        />
                      </td>
                    ) : null}
                    <td className={`${cellPad} font-medium text-[var(--foreground)]`}>
                      <Link
                        href={`/leads/${row.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="hover:text-[var(--primary)] hover:underline"
                      >
                        {row.display_name}
                      </Link>
                      {row.do_not_contact ? (
                        <StatusBadge label="DNC" tone="danger" className="ml-2" />
                      ) : null}
                    </td>
                    {visibleColumns.has("company") ? (
                      <td className={`${cellPad} text-[var(--text-secondary)]`}>
                        {row.company_name ?? "—"}
                      </td>
                    ) : null}
                    {visibleColumns.has("status") ? (
                      <td className={cellPad}>
                        <StatusBadge
                          label={row.overall_status?.label ?? "Not contacted"}
                          kind={
                            row.overall_status
                              ? statusKindMap.get(row.overall_status.id)
                              : null
                          }
                        />
                      </td>
                    ) : null}
                    {visibleColumns.has("account") ? (
                      <td className={`${cellPad} text-[var(--text-secondary)]`}>
                        {row.account_id ? (accountMap.get(row.account_id) ?? `#${row.account_id}`) : "—"}
                      </td>
                    ) : null}
                    {visibleColumns.has("owner") ? (
                      <td className={`${cellPad} text-[var(--text-secondary)]`}>
                        {renderLeadOwner(row)}
                      </td>
                    ) : null}
                    {visibleColumns.has("last_activity") ? (
                      <td className={`${cellPad} tabular-nums text-xs text-[var(--text-secondary)]`}>
                        {formatRelativeDate(row.last_activity_at)}
                      </td>
                    ) : null}
                    {visibleColumns.has("email") ? (
                      <td className={`${cellPad} text-xs text-[var(--text-secondary)]`}>
                        {row.primary_email ?? "—"}
                      </td>
                    ) : null}
                    {visibleColumns.has("phone") ? (
                      <td className={`${cellPad} text-xs tabular-nums text-[var(--text-secondary)]`}>
                        {row.primary_phone ?? "—"}
                      </td>
                    ) : null}
                    {visibleColumns.has("country") ? (
                      <td className={`${cellPad} text-xs text-[var(--text-secondary)]`}>
                        {row.country_iso2 ?? "—"}
                      </td>
                    ) : null}
                    {visibleColumns.has("follow_up") ? (
                      <td className={`${cellPad} text-xs tabular-nums text-[var(--text-secondary)]`}>
                        {row.next_follow_up_on ?? "—"}
                      </td>
                    ) : null}
                    {visibleColumns.has("flags") ? (
                      <td className={cellPad}>
                        {row.needs_review || row.flags.length > 0 ? (
                          <span className="inline-flex items-center gap-1 text-xs text-[var(--status-warning-fg)]">
                            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                            {row.flags.length || 1}
                          </span>
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">—</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>

          {/* Mobile stacked cards */}
          <div className="space-y-2.5 md:hidden">
            {items.map((row) => (
              <Link
                key={row.id}
                href={`/leads/${row.id}`}
                className="block rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3.5 shadow-xs transition-colors hover:border-[var(--border-strong)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--foreground)]">
                      {row.display_name}
                    </p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      {row.company_name ?? "No company"}
                      {row.account_id && accountMap.get(row.account_id)
                        ? ` · ${accountMap.get(row.account_id)}`
                        : ""}
                    </p>
                  </div>
                  <StatusBadge
                    label={row.overall_status?.label ?? "Not contacted"}
                    kind={
                      row.overall_status
                        ? statusKindMap.get(row.overall_status.id)
                        : null
                    }
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span>{renderLeadOwner(row)}</span>
                  <span>Last activity: {formatRelativeDate(row.last_activity_at)}</span>
                </div>
              </Link>
            ))}
          </div>

          {/* Pagination + page size footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-[var(--text-secondary)]">
            <div className="flex items-center gap-2">
              <span>
                Showing <strong className="text-[var(--foreground)]">{items.length}</strong>
                {typeof data?.estimated_total === "number"
                  ? ` of ~${data.estimated_total.toLocaleString()}`
                  : ""}
              </span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  resetPagination();
                }}
                className="h-7 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-xs text-[var(--foreground)]"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} / page
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                disabled={cursorStack.length <= 1}
                onClick={() => {
                  setCursorStack((prev) => prev.slice(0, -1));
                  setSelectedIds(new Set());
                }}
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!data?.next}
                onClick={() => {
                  if (!data?.next) return;
                  setCursorStack((prev) => [...prev, data.next]);
                  setSelectedIds(new Set());
                }}
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </>
      )}

      {showAddModal ? (
        <AddLeadModal
          open={showAddModal}
          onClose={() => setShowAddModal(false)}
          accountId={lockedAccountId}
        />
      ) : null}
    </div>
  );
}
