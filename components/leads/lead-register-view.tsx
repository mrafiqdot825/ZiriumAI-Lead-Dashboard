"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Ban,
  Bookmark,
  BookmarkPlus,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  Columns3,
  Download,
  Inbox,
  MailX,
  PauseCircle,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Video,
  X,
} from "lucide-react";
import {
  buildLeadsSearchParams,
  prefetchLeadDetail,
  useBootstrap,
  useBulkLeads,
  useCreateSavedView,
  useDeleteSavedView,
  useLeadFacets,
  useLeads,
  useLeadSearch,
} from "@/lib/api/queries";
import type { LeadListFilters, LeadListRow } from "@/lib/api/types";
import { ALLOWED_CHANNELS, type LeadSort } from "@/lib/leads/filters";
import { AddLeadModal } from "./add-lead-modal";
import { useToast } from "@/components/providers/toast-provider";

type ColumnKey =
  | "company"
  | "country"
  | "status"
  | "email"
  | "phone"
  | "account"
  | "follow_up"
  | "flags";

const ALL_COLUMNS: Array<{ key: ColumnKey; label: string }> = [
  { key: "company", label: "Company" },
  { key: "country", label: "Country" },
  { key: "status", label: "Status" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "account", label: "Account" },
  { key: "follow_up", label: "Next Follow-up" },
  { key: "flags", label: "Flags" },
];

const FLAG_LABELS: Record<string, string> = {
  email_generic: "Generic mailbox (never auto-merged)",
  phone_country_unknown: "Phone missing country code",
  phone_assumed_plus_prefix: "Phone assumed + prefix",
  website_is_social_page: "Website points to a social page",
  conflict_shared_key: "Shared contact key with another name",
};

interface LeadRegisterViewProps {
  title: string;
  subtitle?: string;
  lockedAccountId?: number;
  lockedSourceListId?: number;
  initialViewId?: number;
}

export function LeadRegisterView({
  title,
  subtitle,
  lockedAccountId,
  lockedSourceListId,
  initialViewId,
}: LeadRegisterViewProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: bootstrap } = useBootstrap();
  const canWrite = bootstrap?.user.role !== "marketing";
  const canAddLead =
    canWrite ||
    Boolean(
      lockedAccountId &&
        bootstrap?.accounts.some((a) => a.id === lockedAccountId),
    );

  // Filter & pagination state
  const [statusId, setStatusId] = useState<number | undefined>(undefined);
  const [channel, setChannel] = useState<string>("");
  const [country, setCountry] = useState<string>("");
  const [tag, setTag] = useState<string>("");
  const [needsReview, setNeedsReview] = useState<boolean | undefined>(undefined);
  const [doNotContact, setDoNotContact] = useState<boolean | undefined>(undefined);
  const [emailMissing, setEmailMissing] = useState<boolean>(false);
  const [dueBefore, setDueBefore] = useState<string>("");
  const [searchInput, setSearchInput] = useState<string>("");
  const [appliedSearch, setAppliedSearch] = useState<string>("");
  const [sort, setSort] = useState<LeadSort>("-id");
  const [cursorStack, setCursorStack] = useState<Array<string | null>>([null]);
  const [pageSize, setPageSize] = useState<number>(10);
  const [activePreset, setActivePreset] = useState<string | null>(null);

  // UI controls
  const [density, setDensity] = useState<"comfortable" | "compact">("comfortable");
  const [visibleColumns, setVisibleColumns] = useState<Set<ColumnKey>>(
    () => new Set<ColumnKey>(["company", "country", "status", "email", "account", "follow_up", "flags"]),
  );
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [bulkAction, setBulkAction] = useState<string>("");
  const [bulkValue, setBulkValue] = useState<string>("");
  const [bulkStatusMsg, setBulkStatusMsg] = useState<string | null>(null);
  const [savingViewName, setSavingViewName] = useState<string | null>(null);

  // Apply initialViewId from URL if present and matches bootstrap saved_views
  const activeSavedView = useMemo(() => {
    if (!initialViewId || !bootstrap?.saved_views) return null;
    return bootstrap.saved_views.find((v) => v.id === initialViewId) ?? null;
  }, [initialViewId, bootstrap]);

  const currentCursor = cursorStack[cursorStack.length - 1] ?? null;

  const filters: LeadListFilters = useMemo(
    () => ({
      account: lockedAccountId,
      source_list: lockedSourceListId,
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

  // Parallel open: leads (R) + facets (S)
  const { data: leadsData, isLoading: leadsLoading, error: leadsError } = useLeads(filters);
  const { data: facets } = useLeadFacets(filters);
  const { data: typeAhead } = useLeadSearch(searchInput);

  const bulkMutation = useBulkLeads();
  const createViewMutation = useCreateSavedView();
  const deleteViewMutation = useDeleteSavedView();

  const statuses = useMemo(() => bootstrap?.statuses ?? [], [bootstrap?.statuses]);
  const accounts = useMemo(() => bootstrap?.accounts ?? [], [bootstrap?.accounts]);
  const tags = useMemo(() => bootstrap?.tags ?? [], [bootstrap?.tags]);
  const savedViews = useMemo(() => bootstrap?.saved_views ?? [], [bootstrap?.saved_views]);

  const statusById = useMemo(() => {
    const m = new Map<number, { label: string; color: string | null }>();
    for (const s of statuses) m.set(s.id, { label: s.label, color: s.color });
    return m;
  }, [statuses]);

  const accountById = useMemo(() => {
    const m = new Map<number, string>();
    for (const a of accounts) m.set(a.id, a.name);
    return m;
  }, [accounts]);

  function resetPagination() {
    setCursorStack([null]);
    setSelectedIds(new Set());
  }

  function clearAllFilters() {
    setStatusId(undefined);
    setChannel("");
    setCountry("");
    setTag("");
    setNeedsReview(undefined);
    setDoNotContact(undefined);
    setEmailMissing(false);
    setDueBefore("");
    setSearchInput("");
    setAppliedSearch("");
    setActivePreset(null);
    resetPagination();
  }

  function applyBuiltInPreset(presetKey: string) {
    clearAllFilters();
    setActivePreset(presetKey);
    const todayStr = new Date().toISOString().slice(0, 10);
    if (presetKey === "replied") {
      const s = statuses.find((st) => st.code === "replied");
      if (s) setStatusId(s.id);
    } else if (presetKey === "follow_up_due") {
      setDueBefore(todayStr);
      setSort("next_follow_up_on");
    } else if (presetKey === "not_contacted") {
      const s = statuses.find((st) => st.code === "not_contacted");
      if (s) setStatusId(s.id);
    } else if (presetKey === "meetings") {
      const s = statuses.find((st) => st.code === "meeting_agreed");
      if (s) setStatusId(s.id);
    } else if (presetKey === "email_missing") {
      setEmailMissing(true);
    } else if (presetKey === "needs_review") {
      setNeedsReview(true);
    } else if (presetKey === "parked") {
      setTag("parked");
    }
  }

  function applySavedFilter(filter: Record<string, unknown>, label: string) {
    clearAllFilters();
    setActivePreset(label);
    if (typeof filter.status === "number") setStatusId(filter.status);
    if (typeof filter.channel === "string") setChannel(filter.channel);
    if (typeof filter.country === "string") setCountry(filter.country);
    if (typeof filter.tag === "string") setTag(filter.tag);
    if (typeof filter.needs_review === "boolean") setNeedsReview(filter.needs_review);
    if (typeof filter.do_not_contact === "boolean") setDoNotContact(filter.do_not_contact);
    if (filter.email_missing === true) setEmailMissing(true);
    if (typeof filter.due_before === "string") setDueBefore(filter.due_before);
    if (typeof filter.q === "string") {
      setSearchInput(filter.q);
      setAppliedSearch(filter.q);
    }
  }

  const items: LeadListRow[] = leadsData?.items ?? [];
  const allVisibleSelected =
    items.length > 0 && items.every((row) => selectedIds.has(row.id));

  function toggleSelectAll() {
    if (allVisibleSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((r) => r.id)));
    }
  }

  function toggleRow(id: number) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleColumn(key: ColumnKey) {
    setVisibleColumns((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function handleRunBulk() {
    if (selectedIds.size === 0 || !bulkAction) return;
    setBulkStatusMsg(null);
    const ids = Array.from(selectedIds);

    try {
      if (bulkAction === "add_tag" && bulkValue.trim()) {
        const res = await bulkMutation.mutateAsync({
          lead_ids: ids,
          action: "add_tag",
          tag: bulkValue.trim(),
        });
        const msg = `Added tag to ${res.updated} leads.`;
        setBulkStatusMsg(msg);
        toast.success(msg);
      } else if (bulkAction === "remove_tag" && bulkValue.trim()) {
        const res = await bulkMutation.mutateAsync({
          lead_ids: ids,
          action: "remove_tag",
          tag: bulkValue.trim(),
        });
        const msg = `Removed tag from ${res.updated} leads.`;
        setBulkStatusMsg(msg);
        toast.info(msg);
      } else if (bulkAction === "set_account") {
        const res = await bulkMutation.mutateAsync({
          lead_ids: ids,
          action: "set_account",
          account_id: bulkValue ? Number(bulkValue) : null,
        });
        const msg = `Updated account on ${res.updated} leads.`;
        setBulkStatusMsg(msg);
        toast.success(msg);
      } else if (bulkAction === "dnc_on") {
        const res = await bulkMutation.mutateAsync({
          lead_ids: ids,
          action: "set_do_not_contact",
          do_not_contact: true,
        });
        const msg = `Marked ${res.updated} leads as do-not-contact.`;
        setBulkStatusMsg(msg);
        toast.warning(msg);
      } else if (bulkAction === "dnc_off") {
        const res = await bulkMutation.mutateAsync({
          lead_ids: ids,
          action: "set_do_not_contact",
          do_not_contact: false,
        });
        const msg = `Cleared do-not-contact on ${res.updated} leads.`;
        setBulkStatusMsg(msg);
        toast.success(msg);
      } else {
        return;
      }
      setSelectedIds(new Set());
      setBulkAction("");
      setBulkValue("");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Bulk update failed.";
      setBulkStatusMsg(msg);
      toast.error(msg);
    }
  }

  async function handleSaveCurrentView() {
    if (!savingViewName?.trim()) return;
    const filterPayload: Record<string, unknown> = {};
    if (statusId !== undefined) filterPayload.status = statusId;
    if (channel) filterPayload.channel = channel;
    if (country) filterPayload.country = country;
    if (tag) filterPayload.tag = tag;
    if (needsReview !== undefined) filterPayload.needs_review = needsReview;
    if (doNotContact !== undefined) filterPayload.do_not_contact = doNotContact;
    if (emailMissing) filterPayload.email_missing = true;
    if (dueBefore) filterPayload.due_before = dueBefore;
    if (appliedSearch) filterPayload.q = appliedSearch;

    await createViewMutation.mutateAsync({
      name: savingViewName.trim(),
      filter: filterPayload,
      shared: false,
    });
    setSavingViewName(null);
  }

  const exportUrl = useMemo(() => {
    const qs = buildLeadsSearchParams({ ...filters, cursor: undefined, limit: undefined }).toString();
    return `/api/v1/leads/export.csv${qs ? `?${qs}` : ""}`;
  }, [filters]);

  const cellPad = density === "compact" ? "px-3 py-1.5" : "px-3 py-3";

  return (
    <div className="w-full space-y-4">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
          {subtitle ? (
            <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{subtitle}</p>
          ) : null}
          {activeSavedView ? (
            <button
              type="button"
              onClick={() => applySavedFilter(activeSavedView.filter, activeSavedView.name)}
              className="mt-1 text-xs font-medium text-brand-cyan-deep underline"
            >
              Apply view &ldquo;{activeSavedView.name}&rdquo;
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={exportUrl}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3.5 text-xs font-semibold text-foreground shadow-xs transition hover:bg-[var(--surface-secondary)]"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Export CSV
          </a>

          {canAddLead ? (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-cyan-deep"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              Add Lead
            </button>
          ) : null}
        </div>
      </div>

      {/* Default & Saved View Chips */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: "replied", label: "Replied – needs answer", icon: Inbox },
          { key: "follow_up_due", label: "Follow-up due", icon: CalendarClock },
          { key: "not_contacted", label: "Not yet contacted", icon: CircleDashed },
          { key: "meetings", label: "Meetings", icon: Video },
          { key: "email_missing", label: "Email missing", icon: MailX },
          { key: "needs_review", label: "Needs review", icon: AlertTriangle },
          { key: "parked", label: "Parked", icon: PauseCircle },
        ].map((preset) => {
          const PresetIcon = preset.icon;
          const isActive = activePreset === preset.key;
          return (
            <button
              key={preset.key}
              type="button"
              onClick={() => applyBuiltInPreset(preset.key)}
              className={
                isActive
                  ? "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-brand-cyan px-3.5 text-xs font-semibold text-white shadow-xs transition"
                  : "inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border)] bg-white px-3.5 text-xs font-medium text-foreground transition hover:bg-[var(--surface-secondary)]"
              }
            >
              <PresetIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {preset.label}
            </button>
          );
        })}

        {savedViews.map((v) => (
          <span
            key={v.id}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-brand-cyan/30 bg-brand-cyan/10 px-3 text-xs font-medium text-brand-cyan-deep"
          >
            <Bookmark className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={() => applySavedFilter(v.filter, v.name)}
              className="hover:underline"
            >
              {v.name}
            </button>
            <button
              type="button"
              aria-label={`Delete saved view ${v.name}`}
              onClick={() => void deleteViewMutation.mutateAsync(v.id)}
              className="rounded-full p-0.5 transition hover:bg-brand-cyan/20"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </span>
        ))}

        {savingViewName !== null ? (
          <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-brand-cyan/40 bg-white px-3">
            <input
              value={savingViewName}
              onChange={(e) => setSavingViewName(e.target.value)}
              placeholder="View name…"
              className="w-28 bg-transparent text-xs text-foreground focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleSaveCurrentView()}
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-brand-cyan-deep hover:underline"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Save
            </button>
            <button
              type="button"
              onClick={() => setSavingViewName(null)}
              aria-label="Cancel save view"
              className="text-[var(--text-secondary)] hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setSavingViewName("")}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-dashed border-[var(--border)] bg-white px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:border-brand-cyan/50 hover:text-foreground"
          >
            <BookmarkPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Save view
          </button>
        )}
      </div>

      {/* Search & Filter Bar */}
      <div className="space-y-3 rounded-xl border border-[var(--border)] bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          {/* Type-ahead search */}
          <div className="relative min-w-[240px] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--text-secondary)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setAppliedSearch(searchInput.trim());
                  resetPagination();
                }
              }}
              placeholder="Search name, email, or phone (press Enter to filter)…"
              className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)]/50 pl-9 pr-3 text-sm text-foreground placeholder:text-[var(--text-secondary)] focus:border-brand-cyan focus:bg-white focus:outline-none"
            />
            {searchInput.trim().length >= 3 &&
            searchInput.trim() !== appliedSearch &&
            typeAhead &&
            typeAhead.items.length > 0 ? (
              <div className="absolute left-0 right-0 top-10 z-30 rounded-lg border border-[var(--border)] bg-white p-1.5 shadow-lg">
                <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                  Quick matches
                </p>
                {typeAhead.items.map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    onClick={() => {
                      setSearchInput(hit.display_name);
                      setAppliedSearch(hit.display_name);
                      resetPagination();
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs hover:bg-[var(--surface-secondary)]"
                  >
                    <span className="font-medium text-foreground">
                      {hit.display_name}
                      {hit.company_name ? (
                        <span className="ml-1.5 text-[var(--text-secondary)]">
                          · {hit.company_name}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {hit.primary_email ?? hit.primary_phone ?? ""}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* Sort */}
          <select
            aria-label="Sort leads"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as LeadSort);
              resetPagination();
            }}
            className="h-9 shrink-0 rounded-lg border border-[var(--border)] bg-white px-3 text-xs font-medium text-foreground"
          >
            <option value="-id">Sort: Newest first</option>
            <option value="next_follow_up_on">Sort: Next follow-up</option>
            <option value="-last_activity_at">Sort: Last activity</option>
            <option value="full_name_norm">Sort: Name A–Z</option>
          </select>

          {/* Density */}
          <button
            type="button"
            onClick={() => setDensity((d) => (d === "comfortable" ? "compact" : "comfortable"))}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3 text-xs font-medium text-foreground transition hover:bg-[var(--surface-secondary)]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {density === "compact" ? "Compact" : "Comfortable"}
          </button>

          {/* Column chooser */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowColumnMenu((s) => !s)}
              className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3 text-xs font-medium text-foreground transition hover:bg-[var(--surface-secondary)]"
            >
              <Columns3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Columns
            </button>
            {showColumnMenu ? (
              <div className="absolute right-0 top-10 z-30 w-44 rounded-lg border border-[var(--border)] bg-white p-2 shadow-lg">
                {ALL_COLUMNS.map((col) => (
                  <label
                    key={col.key}
                    className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs text-foreground hover:bg-[var(--surface-secondary)]"
                  >
                    <input
                      type="checkbox"
                      checked={visibleColumns.has(col.key)}
                      onChange={() => toggleColumn(col.key)}
                    />
                    {col.label}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        </div>

        {/* Filter dropdowns */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Filter by status"
            value={statusId ?? ""}
            onChange={(e) => {
              setStatusId(e.target.value ? Number(e.target.value) : undefined);
              resetPagination();
            }}
            className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-foreground"
          >
            <option value="">All statuses</option>
            {statuses.map((st) => {
              const facetCnt = facets?.by_status.find((f) => f.id === st.id)?.count;
              return (
                <option key={st.id} value={st.id}>
                  {st.label}
                  {facetCnt !== undefined ? ` (${facetCnt})` : ""}
                </option>
              );
            })}
          </select>

          <select
            aria-label="Filter by channel"
            value={channel}
            onChange={(e) => {
              setChannel(e.target.value);
              resetPagination();
            }}
            className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 capitalize text-foreground"
          >
            <option value="">All channels</option>
            {ALLOWED_CHANNELS.map((ch) => (
              <option key={ch} value={ch}>
                {ch}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by country"
            value={country}
            onChange={(e) => {
              setCountry(e.target.value);
              resetPagination();
            }}
            className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-foreground"
          >
            <option value="">All countries</option>
            {(facets?.by_country ?? []).map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} ({c.count})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by tag"
            value={tag}
            onChange={(e) => {
              setTag(e.target.value);
              resetPagination();
            }}
            className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-foreground"
          >
            <option value="">All tags</option>
            {tags.map((t) => (
              <option key={t.id} value={t.name}>
                #{t.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={clearAllFilters}
            className="ml-auto inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3 text-xs font-medium text-brand-cyan-deep transition hover:bg-[var(--surface-secondary)]"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Reset filters
          </button>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {canWrite && selectedIds.size > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-brand-cyan/40 bg-brand-cyan/10 px-4 py-2.5 text-xs">
          <span className="font-semibold text-brand-cyan-deep">
            {selectedIds.size} selected
          </span>

          <select
            aria-label="Bulk action"
            value={bulkAction}
            onChange={(e) => {
              setBulkAction(e.target.value);
              setBulkValue("");
            }}
            className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-foreground"
          >
            <option value="">Choose action…</option>
            <option value="set_account">Assign account</option>
            <option value="add_tag">Add tag</option>
            <option value="remove_tag">Remove tag</option>
            <option value="dnc_on">Mark do-not-contact</option>
            <option value="dnc_off">Clear do-not-contact</option>
          </select>

          {bulkAction === "set_account" ? (
            <select
              value={bulkValue}
              onChange={(e) => setBulkValue(e.target.value)}
              className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-foreground"
            >
              <option value="">(Unassigned)</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.platform})
                </option>
              ))}
            </select>
          ) : null}

          {bulkAction === "add_tag" || bulkAction === "remove_tag" ? (
            <input
              value={bulkValue}
              onChange={(e) => setBulkValue(e.target.value)}
              placeholder="tag name"
              className="w-36 rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-foreground"
            />
          ) : null}

          <button
            type="button"
            disabled={!bulkAction || bulkMutation.isPending}
            onClick={() => void handleRunBulk()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-3.5 font-semibold text-white transition hover:bg-brand-cyan-deep disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {bulkMutation.isPending ? "Applying…" : "Apply"}
          </button>

          <button
            type="button"
            onClick={() => setSelectedIds(new Set())}
            className="ml-auto inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-brand-cyan/30 bg-white px-2.5 text-xs font-medium text-[var(--text-secondary)] transition hover:text-foreground"
          >
            <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Clear selection
          </button>
        </div>
      ) : null}

      {bulkStatusMsg ? (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {bulkStatusMsg}
        </p>
      ) : null}

      {/* Table */}
      <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-white shadow-xs">
        {leadsError ? (
          <div role="alert" className="p-6 text-sm text-red-700">
            Failed to load leads: {leadsError.message}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[var(--border)] text-left text-sm">
              <thead className="bg-[var(--surface-secondary)] text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                <tr>
                  {canWrite ? (
                    <th className="w-10 px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label="Select all visible leads"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAll}
                      />
                    </th>
                  ) : null}
                  <th className="px-3 py-2.5">Lead</th>
                  {visibleColumns.has("company") ? <th className="px-3 py-2.5">Company</th> : null}
                  {visibleColumns.has("country") ? <th className="px-3 py-2.5">Country</th> : null}
                  {visibleColumns.has("status") ? <th className="px-3 py-2.5">Status</th> : null}
                  {visibleColumns.has("email") ? <th className="px-3 py-2.5">Email</th> : null}
                  {visibleColumns.has("phone") ? <th className="px-3 py-2.5">Phone</th> : null}
                  {visibleColumns.has("account") ? <th className="px-3 py-2.5">Account</th> : null}
                  {visibleColumns.has("follow_up") ? (
                    <th className="px-3 py-2.5">Follow-up</th>
                  ) : null}
                  {visibleColumns.has("flags") ? <th className="px-3 py-2.5">Flags</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {leadsLoading ? (
                  [1, 2, 3, 4, 5].map((n) => (
                    <tr key={n}>
                      <td colSpan={10} className="px-3 py-3">
                        <div className="h-5 w-full animate-pulse rounded bg-slate-100" />
                      </td>
                    </tr>
                  ))
                ) : items.length === 0 ? (
                  <tr>
                    <td
                      colSpan={10}
                      className="px-4 py-10 text-center text-sm text-[var(--text-secondary)]"
                    >
                      No leads match the current filters.
                    </td>
                  </tr>
                ) : (
                  items.map((row) => {
                    const stMeta = row.overall_status
                      ? statusById.get(row.overall_status.id)
                      : null;
                    return (
                      <tr
                        key={row.id}
                        className="transition-colors hover:bg-[var(--surface-secondary)]/50"
                      >
                        {canWrite ? (
                          <td className={cellPad}>
                            <input
                              type="checkbox"
                              aria-label={`Select ${row.display_name}`}
                              checked={selectedIds.has(row.id)}
                              onChange={() => toggleRow(row.id)}
                            />
                          </td>
                        ) : null}
                        <td className={`${cellPad} font-medium text-foreground`}>
                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/leads/${row.id}`}
                              onMouseEnter={() => prefetchLeadDetail(queryClient, row.id)}
                              className="text-brand-cyan-deep hover:underline"
                            >
                              {row.display_name}
                            </Link>
                            {row.do_not_contact ? (
                              <span
                                title="Do not contact"
                                className="inline-flex items-center rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800"
                              >
                                <Ban className="mr-0.5 h-3 w-3" aria-hidden="true" />
                                DNC
                              </span>
                            ) : null}
                          </div>
                        </td>
                        {visibleColumns.has("company") ? (
                          <td className={`${cellPad} text-[var(--text-secondary)]`}>
                            {row.company_name ?? "—"}
                          </td>
                        ) : null}
                        {visibleColumns.has("country") ? (
                          <td className={`${cellPad} text-xs font-medium text-foreground`}>
                            {row.country_iso2 ?? "—"}
                          </td>
                        ) : null}
                        {visibleColumns.has("status") ? (
                          <td className={cellPad}>
                            {row.overall_status ? (
                              <span
                                className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium text-white"
                                style={{
                                  backgroundColor: stMeta?.color || "var(--brand-cyan)",
                                }}
                              >
                                {row.overall_status.label}
                              </span>
                            ) : (
                              <span className="text-xs text-[var(--text-secondary)]">—</span>
                            )}
                          </td>
                        ) : null}
                        {visibleColumns.has("email") ? (
                          <td className={`${cellPad} text-xs text-[var(--text-secondary)]`}>
                            {row.primary_email ?? "—"}
                          </td>
                        ) : null}
                        {visibleColumns.has("phone") ? (
                          <td className={`${cellPad} text-xs text-[var(--text-secondary)]`}>
                            {row.primary_phone ?? "—"}
                          </td>
                        ) : null}
                        {visibleColumns.has("account") ? (
                          <td className={`${cellPad} text-xs text-foreground`}>
                            {row.account_id ? accountById.get(row.account_id) ?? `#${row.account_id}` : "—"}
                          </td>
                        ) : null}
                        {visibleColumns.has("follow_up") ? (
                          <td className={`${cellPad} text-xs tabular-nums text-[var(--text-secondary)]`}>
                            {row.next_follow_up_on ?? "—"}
                          </td>
                        ) : null}
                        {visibleColumns.has("flags") ? (
                          <td className={cellPad}>
                            <div className="flex flex-wrap gap-1">
                              {row.needs_review ? (
                                <span
                                  title="Needs review"
                                  className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900"
                                >
                                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                  review
                                </span>
                              ) : null}
                              {row.flags.map((fl) => (
                                <span
                                  key={fl}
                                  title={FLAG_LABELS[fl] ?? fl}
                                  className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                                >
                                  {fl}
                                </span>
                              ))}
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Keyset pagination footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface-secondary)]/40 px-4 py-2.5 text-xs text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Page <strong className="text-foreground">{cursorStack.length}</strong> · Showing{" "}
              <strong className="text-foreground">
                {items.length > 0
                  ? `${(cursorStack.length - 1) * pageSize + 1}–${(cursorStack.length - 1) * pageSize + items.length}`
                  : "0"}
              </strong>{" "}
              leads
            </span>
            <label className="inline-flex items-center gap-1.5">
              <span>Per page:</span>
              <select
                aria-label="Leads per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCursorStack([null]);
                  setSelectedIds(new Set());
                }}
                className="h-7 rounded-md border border-[var(--border)] bg-white px-2 text-xs font-medium text-foreground"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </label>
          </div>
          <div className="flex items-center gap-2">
            {cursorStack.length > 2 ? (
              <button
                type="button"
                onClick={() => {
                  setCursorStack([null]);
                  setSelectedIds(new Set());
                }}
                className="inline-flex h-8 items-center rounded-lg border border-[var(--border)] bg-white px-2.5 font-medium text-foreground hover:bg-[var(--surface-secondary)]"
              >
                First
              </button>
            ) : null}
            <button
              type="button"
              disabled={cursorStack.length <= 1}
              onClick={() => {
                setCursorStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
                setSelectedIds(new Set());
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border)] bg-white px-2.5 font-medium text-foreground hover:bg-[var(--surface-secondary)] disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Previous
            </button>
            <button
              type="button"
              disabled={!leadsData?.next}
              onClick={() => {
                if (!leadsData?.next) return;
                setCursorStack((prev) => [...prev, leadsData.next]);
                setSelectedIds(new Set());
              }}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--border)] bg-white px-2.5 font-medium text-foreground hover:bg-[var(--surface-secondary)] disabled:opacity-40"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <AddLeadModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        accountId={lockedAccountId}
      />
    </div>
  );
}
