"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import type {
  AccountTodayResponse,
  ActivityLogResponse,
  AdminAccountItem,
  AdminCustomFieldItem,
  AdminRuleItem,
  AdminRuleTestResult,
  AdminStatusAliasItem,
  AdminStatusItem,
  AdminTagItem,
  AdminTemplateItem,
  AdminUserItem,
  BootstrapResponse,
  BootstrapSavedView,
  BulkLeadPayload,
  BulkLeadResponse,
  ChatMessageItem,
  CreateLeadPayload,
  CreateLeadResponse,
  DraftQueueResponse,
  DuplicateComparisonResponse,
  DuplicateListResponse,
  FollowUpQueueResponse,
  LeadDetailResponse,
  LeadFacetsResponse,
  LeadListFilters,
  LeadListResponse,
  LinkedInProfileItem,
  ImportBatchHistoryItem,
  ReportsResponse,
  SavedMappingItem,
  SearchLeadItem,
  SidebarCountsResponse,
  StagedUploadItem,
  TimelineResponse,
} from "./types";

export class ApiError extends Error {
  status: number;
  code: string;
  body: Record<string, unknown> | null;

  constructor(
    status: number,
    message: string,
    code = "api_error",
    body: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (response.status === 401) {
    throw new ApiError(401, "Authentication required.", "unauthorized");
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    throw new ApiError(
      response.status,
      typeof body?.detail === "string"
        ? body.detail
        : `Request failed with status ${response.status}`,
      typeof body?.code === "string" ? body.code : "api_error",
      body,
    );
  }

  return (await response.json()) as T;
}

export function buildLeadsSearchParams(filters: LeadListFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.account !== undefined) params.set("account", String(filters.account));
  if (filters.source_list !== undefined) params.set("source_list", String(filters.source_list));
  if (filters.status !== undefined) params.set("status", String(filters.status));
  if (filters.channel) params.set("channel", filters.channel);
  if (filters.country) params.set("country", filters.country);
  if (filters.owner !== undefined) params.set("owner", String(filters.owner));
  if (filters.tag) params.set("tag", filters.tag);
  if (filters.flag) params.set("flag", filters.flag);
  if (filters.needs_review !== undefined) params.set("needs_review", String(filters.needs_review));
  if (filters.do_not_contact !== undefined) {
    params.set("do_not_contact", String(filters.do_not_contact));
  }
  if (filters.email_missing) params.set("email_missing", "true");
  if (filters.due_before) params.set("due_before", filters.due_before);
  if (filters.q) params.set("q", filters.q);
  if (filters.sort) params.set("sort", filters.sort);
  if (filters.limit !== undefined) params.set("limit", String(filters.limit));
  if (filters.cursor) params.set("cursor", filters.cursor);
  return params;
}

export const queryKeys = {
  bootstrap: ["bootstrap"] as const,
  sidebarCounts: ["sidebar", "counts"] as const,
  accountToday: (accountId: number) => ["accounts", accountId, "today"] as const,
  leads: (filters: LeadListFilters) => ["leads", filters] as const,
  leadFacets: (filters: LeadListFilters) => ["leads", "facets", filters] as const,
  leadDetail: (id: number) => ["leads", "detail", id] as const,
  leadTimeline: (id: number, cursor?: string | null) => ["leads", "timeline", id, cursor ?? null] as const,
  search: (q: string) => ["search", q] as const,
};

/** Class L: 5 minutes staleTime in memory; browser revalidates via ETag on reload. */
export function useBootstrap(): UseQueryResult<BootstrapResponse, ApiError> {
  return useQuery<BootstrapResponse, ApiError>({
    queryKey: queryKeys.bootstrap,
    queryFn: () =>
      apiFetch<BootstrapResponse>("/api/v1/bootstrap", { cache: "no-cache" }),
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });
}

/** Class S: 15 seconds staleTime, refreshes every 15s while tab is visible. */
export function useSidebarCounts(): UseQueryResult<SidebarCountsResponse, ApiError> {
  return useQuery<SidebarCountsResponse, ApiError>({
    queryKey: queryKeys.sidebarCounts,
    queryFn: () => apiFetch<SidebarCountsResponse>("/api/v1/sidebar/counts"),
    staleTime: 15 * 1000,
    refetchInterval: 15 * 1000,
    refetchIntervalInBackground: false,
  });
}

/** Class S: 15 seconds staleTime for per-account daily & weekly limit usage. */
export function useAccountToday(
  accountId: number,
): UseQueryResult<AccountTodayResponse, ApiError> {
  return useQuery<AccountTodayResponse, ApiError>({
    queryKey: queryKeys.accountToday(accountId),
    queryFn: () => apiFetch<AccountTodayResponse>(`/api/v1/accounts/${accountId}/today`),
    staleTime: 15 * 1000,
    enabled: Number.isInteger(accountId) && accountId > 0,
  });
}

/** Class R: revalidate with ETag on focus / mount. */
export function useLeads(
  filters: LeadListFilters,
): UseQueryResult<LeadListResponse, ApiError> {
  const qs = buildLeadsSearchParams(filters).toString();
  return useQuery<LeadListResponse, ApiError>({
    queryKey: queryKeys.leads(filters),
    queryFn: () => apiFetch<LeadListResponse>(`/api/v1/leads${qs ? `?${qs}` : ""}`),
    staleTime: 0,
  });
}

/** Class S: 15 seconds staleTime for filter chip counts. */
export function useLeadFacets(
  filters: LeadListFilters,
): UseQueryResult<LeadFacetsResponse, ApiError> {
  const facetFilters: LeadListFilters = { ...filters, cursor: undefined, limit: undefined, sort: undefined };
  const qs = buildLeadsSearchParams(facetFilters).toString();
  return useQuery<LeadFacetsResponse, ApiError>({
    queryKey: queryKeys.leadFacets(facetFilters),
    queryFn: () => apiFetch<LeadFacetsResponse>(`/api/v1/leads/facets${qs ? `?${qs}` : ""}`),
    staleTime: 15 * 1000,
  });
}

/** Class S: type-ahead search (min 3 chars). */
export function useLeadSearch(
  q: string,
): UseQueryResult<{ items: SearchLeadItem[] }, ApiError> {
  const trimmed = q.trim();
  return useQuery<{ items: SearchLeadItem[] }, ApiError>({
    queryKey: queryKeys.search(trimmed),
    queryFn: () =>
      apiFetch<{ items: SearchLeadItem[] }>(`/api/v1/search?q=${encodeURIComponent(trimmed)}`),
    staleTime: 15 * 1000,
    enabled: trimmed.length >= 3,
  });
}

export function useCreateLead() {
  const queryClient = useQueryClient();
  return useMutation<
    CreateLeadResponse,
    ApiError,
    { payload: CreateLeadPayload; idempotencyKey: string }
  >({
    mutationFn: ({ payload, idempotencyKey }) =>
      apiFetch<CreateLeadResponse>("/api/v1/leads", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

export function useBulkLeads() {
  const queryClient = useQueryClient();
  return useMutation<BulkLeadResponse, ApiError, BulkLeadPayload>({
    mutationFn: (payload) =>
      apiFetch<BulkLeadResponse>("/api/v1/leads/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

export function useCreateSavedView() {
  const queryClient = useQueryClient();
  return useMutation<
    { view: BootstrapSavedView },
    ApiError,
    { name: string; filter: Record<string, unknown>; shared?: boolean }
  >({
    mutationFn: (payload) =>
      apiFetch<{ view: BootstrapSavedView }>("/api/v1/saved-views", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap });
    },
  });
}

export function useDeleteSavedView() {
  const queryClient = useQueryClient();
  return useMutation<{ ok: boolean }, ApiError, number>({
    mutationFn: (viewId) =>
      apiFetch<{ ok: boolean }>(`/api/v1/saved-views/${viewId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap });
    },
  });
}

/** Class R: lead detail in one call. */
export function useLeadDetail(id: number): UseQueryResult<LeadDetailResponse, ApiError> {
  return useQuery<LeadDetailResponse, ApiError>({
    queryKey: queryKeys.leadDetail(id),
    queryFn: () => apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}`),
    staleTime: 0,
    enabled: Number.isInteger(id) && id > 0,
  });
}

/** Class R: lead timeline (interactions + activity log). */
export function useLeadTimeline(
  id: number,
  cursor?: string | null,
): UseQueryResult<TimelineResponse, ApiError> {
  const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return useQuery<TimelineResponse, ApiError>({
    queryKey: queryKeys.leadTimeline(id, cursor),
    queryFn: () => apiFetch<TimelineResponse>(`/api/v1/leads/${id}/timeline${qs}`),
    staleTime: 0,
    enabled: Number.isInteger(id) && id > 0,
  });
}

/** Prefetch lead detail + first timeline page on row hover (ENDPOINTS.md Rule #8). */
export function prefetchLeadDetail(queryClient: QueryClient, id: number): void {
  void queryClient.prefetchQuery({
    queryKey: queryKeys.leadDetail(id),
    queryFn: () => apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}`),
    staleTime: 10_000,
  });
  void queryClient.prefetchQuery({
    queryKey: queryKeys.leadTimeline(id, null),
    queryFn: () => apiFetch<TimelineResponse>(`/api/v1/leads/${id}/timeline`),
    staleTime: 10_000,
  });
}

function invalidateLeadQueries(queryClient: QueryClient, id: number, updated?: LeadDetailResponse) {
  if (updated) {
    queryClient.setQueryData(queryKeys.leadDetail(id), updated);
  } else {
    void queryClient.invalidateQueries({ queryKey: queryKeys.leadDetail(id) });
  }
  void queryClient.invalidateQueries({ queryKey: ["leads", "timeline", id] });
  void queryClient.invalidateQueries({ queryKey: ["leads"] });
  void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
}

export function usePatchLead(id: number) {
  const queryClient = useQueryClient();
  return useMutation<
    LeadDetailResponse,
    ApiError,
    { version: number; patch: Record<string, unknown> }
  >({
    mutationFn: ({ version, patch }) =>
      apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "If-Match": `"${version}"`,
        },
        body: JSON.stringify(patch),
      }),
    onSuccess: (updated) => invalidateLeadQueries(queryClient, id, updated),
  });
}

export function useUpsertChannel(id: number) {
  const queryClient = useQueryClient();
  return useMutation<
    LeadDetailResponse,
    ApiError,
    { channel: string; status_id?: number | null; account_id?: number | null }
  >({
    mutationFn: ({ channel, ...payload }) =>
      apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}/channels/${encodeURIComponent(channel)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: (updated) => invalidateLeadQueries(queryClient, id, updated),
  });
}

export function useAddContact(id: number) {
  const queryClient = useQueryClient();
  return useMutation<
    LeadDetailResponse,
    ApiError,
    { kind: string; value: string; label?: string; is_primary?: boolean }
  >({
    mutationFn: (payload) =>
      apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}/contacts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: (updated) => invalidateLeadQueries(queryClient, id, updated),
  });
}

export function useDeleteContact(id: number) {
  const queryClient = useQueryClient();
  return useMutation<LeadDetailResponse, ApiError, number>({
    mutationFn: (cid) =>
      apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}/contacts/${cid}`, {
        method: "DELETE",
      }),
    onSuccess: (updated) => invalidateLeadQueries(queryClient, id, updated),
  });
}

export function useLogInteraction(id: number) {
  const queryClient = useQueryClient();
  return useMutation<
    { interaction_id: number; lead: LeadDetailResponse },
    ApiError,
    {
      channel: string;
      direction: "out" | "in" | "internal";
      kind: "message" | "reply" | "note" | "meeting" | "call";
      body?: string;
      account_id?: number | null;
      status_id?: number | null;
    }
  >({
    mutationFn: (payload) =>
      apiFetch<{ interaction_id: number; lead: LeadDetailResponse }>(
        `/api/v1/leads/${id}/interactions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify(payload),
        },
      ),
    onSuccess: (res) => invalidateLeadQueries(queryClient, id, res.lead),
  });
}

export function useSetFollowUp(id: number) {
  const queryClient = useQueryClient();
  return useMutation<LeadDetailResponse, ApiError, { due_on: string; note?: string }>({
    mutationFn: (payload) =>
      apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}/follow-up`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
    onSuccess: (updated) => invalidateLeadQueries(queryClient, id, updated),
  });
}

export function useCloseFollowUp(id: number) {
  const queryClient = useQueryClient();
  return useMutation<LeadDetailResponse, ApiError, "done" | "skipped">({
    mutationFn: (state) =>
      apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}/follow-up/close`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ state }),
      }),
    onSuccess: (updated) => invalidateLeadQueries(queryClient, id, updated),
  });
}

export function useAddTag(id: number) {
  const queryClient = useQueryClient();
  return useMutation<LeadDetailResponse, ApiError, string>({
    mutationFn: (name) =>
      apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}/tags/${encodeURIComponent(name)}`, {
        method: "PUT",
      }),
    onSuccess: (updated) => {
      invalidateLeadQueries(queryClient, id, updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap });
    },
  });
}

export function useRemoveTag(id: number) {
  const queryClient = useQueryClient();
  return useMutation<LeadDetailResponse, ApiError, string>({
    mutationFn: (name) =>
      apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}/tags/${encodeURIComponent(name)}`, {
        method: "DELETE",
      }),
    onSuccess: (updated) => invalidateLeadQueries(queryClient, id, updated),
  });
}

export function useMergeLead(id: number) {
  const queryClient = useQueryClient();
  return useMutation<LeadDetailResponse, ApiError, number>({
    mutationFn: (dropId) =>
      apiFetch<LeadDetailResponse>(`/api/v1/leads/${id}/merge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ drop_id: dropId }),
      }),
    onSuccess: (updated) => invalidateLeadQueries(queryClient, id, updated),
  });
}

export function useDeleteLead(id: number) {
  const queryClient = useQueryClient();
  return useMutation<{ ok: boolean }, ApiError, void>({
    mutationFn: () =>
      apiFetch<{ ok: boolean }>(`/api/v1/leads/${id}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

export function useEraseLead(id: number) {
  const queryClient = useQueryClient();
  return useMutation<{ ok: boolean }, ApiError, string>({
    mutationFn: (confirmName) =>
      apiFetch<{ ok: boolean }>(`/api/v1/leads/${id}/erase`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm_name: confirmName }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

/** Class L: saved import mappings (5 min staleTime). */
export function useMappings(): UseQueryResult<{ items: SavedMappingItem[] }, ApiError> {
  return useQuery<{ items: SavedMappingItem[] }, ApiError>({
    queryKey: ["mappings"],
    queryFn: () => apiFetch<{ items: SavedMappingItem[] }>("/api/v1/mappings"),
    staleTime: 5 * 60 * 1000,
  });
}

/** Class R: import batch history. */
export function useImportHistory(): UseQueryResult<
  { items: ImportBatchHistoryItem[]; next: string | null },
  ApiError
> {
  return useQuery<{ items: ImportBatchHistoryItem[]; next: string | null }, ApiError>({
    queryKey: ["imports", "history"],
    queryFn: () =>
      apiFetch<{ items: ImportBatchHistoryItem[]; next: string | null }>("/api/v1/imports"),
    staleTime: 0,
  });
}

export function useUndoImport() {
  const queryClient = useQueryClient();
  return useMutation<
    { removed: number; restored: number; not_restored_edited_later: number },
    ApiError,
    number
  >({
    mutationFn: (batchId) =>
      apiFetch<{ removed: number; restored: number; not_restored_edited_later: number }>(
        `/api/v1/imports/${batchId}/undo`,
        { method: "POST" },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["imports", "history"] });
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

/** Class N: Draft queue (never cached — prevents double send). */
export function useDrafts(params: {
  state?: string;
  channel?: string;
  account?: number;
}): UseQueryResult<DraftQueueResponse, ApiError> {
  const sp = new URLSearchParams();
  if (params.state) sp.set("state", params.state);
  if (params.channel) sp.set("channel", params.channel);
  if (params.account) sp.set("account", String(params.account));
  const qs = sp.toString();
  return useQuery<DraftQueueResponse, ApiError>({
    queryKey: ["drafts", params],
    queryFn: () => apiFetch<DraftQueueResponse>(`/api/v1/drafts${qs ? `?${qs}` : ""}`),
    staleTime: 0,
    gcTime: 0,
  });
}

export function useGenerateDrafts() {
  const queryClient = useQueryClient();
  return useMutation<
    {
      created: number;
      skipped_existing: number;
      skipped_do_not_contact: number;
      skipped_cap_reached: number;
    },
    ApiError,
    void
  >({
    mutationFn: () =>
      apiFetch("/api/v1/drafts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["drafts"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

export function usePatchDraft() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ApiError, { id: number; body: string }>({
    mutationFn: ({ id, body }) =>
      apiFetch(`/api/v1/drafts/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["drafts"] });
    },
  });
}

export function useDraftAction() {
  const queryClient = useQueryClient();
  return useMutation<
    unknown,
    ApiError,
    {
      id: number;
      action: "ready" | "skip" | "sent";
      status_id?: number | null;
      next_follow_up_on?: string | null;
    }
  >({
    mutationFn: ({ id, action, status_id, next_follow_up_on }) =>
      apiFetch(`/api/v1/drafts/${id}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body:
          action === "sent"
            ? JSON.stringify({ status_id: status_id ?? null, next_follow_up_on: next_follow_up_on ?? null })
            : undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["drafts"] });
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: ["follow-ups"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

/** Class N: Follow-ups due queue (never cached). */
export function useFollowUps(params?: {
  account?: number;
}): UseQueryResult<FollowUpQueueResponse, ApiError> {
  const sp = new URLSearchParams();
  if (params?.account) sp.set("account", String(params.account));
  const qs = sp.toString();
  return useQuery<FollowUpQueueResponse, ApiError>({
    queryKey: ["follow-ups", params ?? {}],
    queryFn: () => apiFetch<FollowUpQueueResponse>(`/api/v1/follow-ups${qs ? `?${qs}` : ""}`),
    staleTime: 0,
    gcTime: 0,
  });
}

export function usePatchFollowUp() {
  const queryClient = useQueryClient();
  return useMutation<
    unknown,
    ApiError,
    { id: number; state?: "done" | "skipped"; snooze_to?: string }
  >({
    mutationFn: ({ id, state, snooze_to }) =>
      apiFetch(`/api/v1/follow-ups/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state ? { state } : { snooze_to }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["follow-ups"] });
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

// ---------- Phase 6: Needs Review, Activity Log, Team Chat, Reports ----------

export function useDuplicateCandidates(params?: {
  state?: "open" | "merged" | "not_same";
  cursor?: string;
}): UseQueryResult<DuplicateListResponse, ApiError> {
  const sp = new URLSearchParams();
  if (params?.state) sp.set("state", params.state);
  if (params?.cursor) sp.set("cursor", params.cursor);
  const qs = sp.toString();
  return useQuery<DuplicateListResponse, ApiError>({
    queryKey: ["review", "duplicates", params ?? {}],
    queryFn: () =>
      apiFetch<DuplicateListResponse>(
        `/api/v1/review/duplicates${qs ? `?${qs}` : ""}`,
        { cache: "no-cache" },
      ),
    staleTime: 0,
  });
}

export function useDuplicateDetail(
  candidateId: number | null,
): UseQueryResult<DuplicateComparisonResponse, ApiError> {
  return useQuery<DuplicateComparisonResponse, ApiError>({
    queryKey: ["review", "duplicates", "detail", candidateId],
    queryFn: () =>
      apiFetch<DuplicateComparisonResponse>(
        `/api/v1/review/duplicates/${candidateId}`,
        { cache: "no-cache" },
      ),
    enabled: candidateId !== null && candidateId > 0,
    staleTime: 0,
  });
}

export function useMergeDuplicate() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ApiError, { candidateId: number; keep_id: number }>({
    mutationFn: ({ candidateId, keep_id }) =>
      apiFetch(`/api/v1/review/duplicates/${candidateId}/merge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keep_id }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["review"] });
      void queryClient.invalidateQueries({ queryKey: ["leads"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

export function useMarkDuplicateNotSame() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ApiError, { candidateId: number }>({
    mutationFn: ({ candidateId }) =>
      apiFetch(`/api/v1/review/duplicates/${candidateId}/not-same`, {
        method: "POST",
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["review"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

export interface ActivityLogFilters {
  user?: number;
  lead?: number;
  type?: string;
  batch?: number;
  from?: string;
  to?: string;
  cursor?: string;
  limit?: number;
}

export function buildActivitySearchParams(
  filters: ActivityLogFilters,
): URLSearchParams {
  const sp = new URLSearchParams();
  if (filters.user !== undefined) sp.set("user", String(filters.user));
  if (filters.lead !== undefined) sp.set("lead", String(filters.lead));
  if (filters.type) sp.set("type", filters.type);
  if (filters.batch !== undefined) sp.set("batch", String(filters.batch));
  if (filters.from) sp.set("from", filters.from);
  if (filters.to) sp.set("to", filters.to);
  if (filters.cursor) sp.set("cursor", filters.cursor);
  if (filters.limit !== undefined) sp.set("limit", String(filters.limit));
  return sp;
}

export function useActivityLog(
  filters: ActivityLogFilters,
): UseQueryResult<ActivityLogResponse, ApiError> {
  const qs = buildActivitySearchParams(filters).toString();
  return useQuery<ActivityLogResponse, ApiError>({
    queryKey: ["activity", filters],
    queryFn: () =>
      apiFetch<ActivityLogResponse>(`/api/v1/activity${qs ? `?${qs}` : ""}`, {
        cache: "no-cache",
      }),
    staleTime: 0,
  });
}

export function useSendChatMessage() {
  const queryClient = useQueryClient();
  return useMutation<
    { message: ChatMessageItem },
    ApiError,
    {
      body: string;
      lead_id?: number | null;
      mentions?: number[];
      idempotencyKey: string;
    }
  >({
    mutationFn: ({ body, lead_id, mentions, idempotencyKey }) =>
      apiFetch<{ message: ChatMessageItem }>("/api/v1/chat/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({ body, lead_id: lead_id ?? null, mentions: mentions ?? [] }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

export function useEditChatMessage() {
  return useMutation<{ message: ChatMessageItem }, ApiError, { id: number; body: string }>({
    mutationFn: ({ id, body }) =>
      apiFetch<{ message: ChatMessageItem }>(`/api/v1/chat/messages/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      }),
  });
}

export function useDeleteChatMessage() {
  return useMutation<{ id: number; deleted: boolean }, ApiError, { id: number }>({
    mutationFn: ({ id }) =>
      apiFetch<{ id: number; deleted: boolean }>(`/api/v1/chat/messages/${id}`, {
        method: "DELETE",
      }),
  });
}

export function useMarkChatRead() {
  const queryClient = useQueryClient();
  return useMutation<
    { channel_id: number; last_read_msg: number },
    ApiError,
    { last_read_msg: number }
  >({
    mutationFn: ({ last_read_msg }) =>
      apiFetch<{ channel_id: number; last_read_msg: number }>("/api/v1/chat/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ last_read_msg }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

export function useReports(params: {
  from?: string;
  to?: string;
  granularity?: "daily" | "weekly";
}): UseQueryResult<ReportsResponse, ApiError> {
  const sp = new URLSearchParams();
  if (params.from) sp.set("from", params.from);
  if (params.to) sp.set("to", params.to);
  if (params.granularity) sp.set("granularity", params.granularity);
  const qs = sp.toString();
  return useQuery<ReportsResponse, ApiError>({
    queryKey: ["reports", params],
    queryFn: () =>
      apiFetch<ReportsResponse>(`/api/v1/reports${qs ? `?${qs}` : ""}`),
    staleTime: 15 * 1000,
  });
}

// ---------- Phase 7: Admin Settings (Class N, Admin Only) ----------

function invalidateAdminAndBootstrap(queryClient: QueryClient, key: string) {
  void queryClient.invalidateQueries({ queryKey: ["admin", key] });
  void queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap });
  void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
}

export function useAdminUsers(enabled = true) {
  return useQuery<{ items: AdminUserItem[] }, ApiError>({
    queryKey: ["admin", "users"],
    queryFn: () => apiFetch<{ items: AdminUserItem[] }>("/api/v1/users", { cache: "no-store" }),
    enabled,
    staleTime: 0,
  });
}

export function useAdminAccounts(enabled = true) {
  return useQuery<{ items: AdminAccountItem[] }, ApiError>({
    queryKey: ["admin", "accounts"],
    queryFn: () => apiFetch<{ items: AdminAccountItem[] }>("/api/v1/accounts", { cache: "no-store" }),
    enabled,
    staleTime: 0,
  });
}

export function useAdminStatuses(enabled = true) {
  return useQuery<{ items: AdminStatusItem[] }, ApiError>({
    queryKey: ["admin", "statuses"],
    queryFn: () => apiFetch<{ items: AdminStatusItem[] }>("/api/v1/statuses", { cache: "no-store" }),
    enabled,
    staleTime: 0,
  });
}

export function useAdminStatusAliases(enabled = true) {
  return useQuery<{ items: AdminStatusAliasItem[] }, ApiError>({
    queryKey: ["admin", "status-aliases"],
    queryFn: () => apiFetch<{ items: AdminStatusAliasItem[] }>("/api/v1/status-aliases", { cache: "no-store" }),
    enabled,
    staleTime: 0,
  });
}

export function useAdminTemplates(enabled = true) {
  return useQuery<{ items: AdminTemplateItem[] }, ApiError>({
    queryKey: ["admin", "templates"],
    queryFn: () => apiFetch<{ items: AdminTemplateItem[] }>("/api/v1/templates", { cache: "no-store" }),
    enabled,
    staleTime: 0,
  });
}

export function useAdminRules(enabled = true) {
  return useQuery<{ items: AdminRuleItem[] }, ApiError>({
    queryKey: ["admin", "rules"],
    queryFn: () => apiFetch<{ items: AdminRuleItem[] }>("/api/v1/rules", { cache: "no-store" }),
    enabled,
    staleTime: 0,
  });
}

export function useAdminCustomFields(enabled = true) {
  return useQuery<{ items: AdminCustomFieldItem[] }, ApiError>({
    queryKey: ["admin", "custom-fields"],
    queryFn: () => apiFetch<{ items: AdminCustomFieldItem[] }>("/api/v1/custom-fields", { cache: "no-store" }),
    enabled,
    staleTime: 0,
  });
}

export function useAdminTags(enabled = true) {
  return useQuery<{ items: AdminTagItem[] }, ApiError>({
    queryKey: ["admin", "tags"],
    queryFn: () => apiFetch<{ items: AdminTagItem[] }>("/api/v1/tags", { cache: "no-store" }),
    enabled,
    staleTime: 0,
  });
}

export function useAdminMutation<TBody = Record<string, unknown>, TRes = unknown>(
  key: string,
) {
  const queryClient = useQueryClient();
  return useMutation<
    TRes,
    ApiError,
    { url: string; method: "POST" | "PATCH" | "PUT" | "DELETE"; body?: TBody }
  >({
    mutationFn: ({ url, method, body }) =>
      apiFetch<TRes>(url, {
        method,
        headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      }),
    onSuccess: () => {
      invalidateAdminAndBootstrap(queryClient, key);
    },
  });
}

export function useTestRule() {
  return useMutation<AdminRuleTestResult, ApiError, { ruleId: number; leadId: number }>({
    mutationFn: ({ ruleId, leadId }) =>
      apiFetch<AdminRuleTestResult>(`/api/v1/rules/${ruleId}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_id: leadId }),
      }),
  });
}

export function useStagedUploads() {
  return useQuery<{ items: StagedUploadItem[] }, ApiError>({
    queryKey: ["staged-uploads"],
    queryFn: () =>
      apiFetch<{ items: StagedUploadItem[] }>("/api/v1/staged-uploads", {
        cache: "no-store",
      }),
    staleTime: 0,
  });
}

export function useLinkedInProfiles() {
  return useQuery<{ items: LinkedInProfileItem[]; timezone: string }, ApiError>({
    queryKey: ["linkedin-profiles"],
    queryFn: () =>
      apiFetch<{ items: LinkedInProfileItem[]; timezone: string }>(
        "/api/v1/linkedin-profiles",
      ),
    staleTime: 15 * 1000,
  });
}

export function useLinkedInProfile(id: number) {
  return useQuery<{ profile: LinkedInProfileItem; timezone: string }, ApiError>({
    queryKey: ["linkedin-profiles", id],
    queryFn: () =>
      apiFetch<{ profile: LinkedInProfileItem; timezone: string }>(
        `/api/v1/linkedin-profiles/${id}`,
      ),
    enabled: Number.isInteger(id) && id > 0,
    staleTime: 15 * 1000,
  });
}

export function useCreateLinkedInProfile() {
  const queryClient = useQueryClient();
  return useMutation<
    { profile: LinkedInProfileItem },
    ApiError,
    {
      name: string;
      profile_url?: string | null;
      headline?: string | null;
      daily_request_limit?: number | null;
      weekly_request_limit?: number | null;
      notes?: string | null;
      owner_user_id?: number | null;
      member_user_ids?: number[];
    }
  >({
    mutationFn: (body) =>
      apiFetch<{ profile: LinkedInProfileItem }>("/api/v1/linkedin-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["linkedin-profiles"] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}

export function useUpdateLinkedInProfile(id: number) {
  const queryClient = useQueryClient();
  return useMutation<
    { profile: Partial<LinkedInProfileItem> },
    ApiError,
    {
      name?: string;
      profile_url?: string | null;
      headline?: string | null;
      daily_request_limit?: number | null;
      weekly_request_limit?: number | null;
      notes?: string | null;
      owner_user_id?: number | null;
      member_user_ids?: number[];
    }
  >({
    mutationFn: (body) =>
      apiFetch<{ profile: Partial<LinkedInProfileItem> }>(
        `/api/v1/linkedin-profiles/${id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["linkedin-profiles"] });
      void queryClient.invalidateQueries({ queryKey: ["linkedin-profiles", id] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.bootstrap });
      void queryClient.invalidateQueries({ queryKey: queryKeys.sidebarCounts });
    },
  });
}
