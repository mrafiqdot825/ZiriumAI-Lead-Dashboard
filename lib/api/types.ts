import type { SessionUser } from "@/lib/auth/types";

export interface BootstrapAccount {
  id: number;
  name: string;
  platform: string;
  owner_user_id: number | null;
  daily_request_limit: number | null;
  weekly_request_limit: number | null;
}

export interface BootstrapSourceList {
  id: number;
  name: string;
  kind: string | null;
}

export interface BootstrapStatus {
  id: number;
  code: string;
  label: string;
  sort_order: number;
  kind: "open" | "closed_positive" | "closed_negative" | "closed_soft" | "channel_blocked";
  color: string | null;
}

export interface BootstrapTag {
  id: number;
  name: string;
}

export interface BootstrapCustomField {
  id: number;
  key: string;
  label: string;
  type: "text" | "number" | "date" | "dropdown" | "tag";
  options: unknown;
}

export interface BootstrapTemplate {
  id: number;
  name: string;
  channel: string;
  max_len: number | null;
}

export interface BootstrapSavedView {
  id: number;
  owner_id: number;
  name: string;
  filter: Record<string, unknown>;
  shared: boolean;
}

export interface BootstrapResponse {
  user: SessionUser;
  timezone: string;
  accounts: BootstrapAccount[];
  source_lists: BootstrapSourceList[];
  statuses: BootstrapStatus[];
  tags: BootstrapTag[];
  custom_fields: BootstrapCustomField[];
  templates: BootstrapTemplate[];
  saved_views: BootstrapSavedView[];
}

export interface SidebarCountsResponse {
  timezone: string;
  total_leads: number;
  by_account: Record<string, number>;
  by_source_list: Record<string, number>;
  by_status: Record<string, number>;
  drafts_due_today: number;
  follow_ups_due: number;
  needs_review_leads: number;
  open_duplicates: number;
  unread_chat: number;
  accounts_count?: number;
  linkedin_accounts_count?: number;
  pending_staged_uploads?: number;
}

export interface AccountTodayResponse {
  account_id: number;
  name: string;
  platform: string;
  timezone: string;
  daily_used: number;
  daily_limit: number | null;
  daily_remaining: number | null;
  weekly_used: number;
  weekly_limit: number | null;
  weekly_remaining: number | null;
  limit_reached: boolean;
}

export interface LeadListRow {
  id: number;
  display_name: string;
  lead_type: "person" | "business" | "unknown";
  company_name: string | null;
  country_iso2: string | null;
  overall_status: { id: number; label: string } | null;
  primary_email: string | null;
  primary_phone: string | null;
  owner_user_id: number | null;
  account_id: number | null;
  next_follow_up_on: string | null;
  last_activity_at: string | null;
  needs_review: boolean;
  do_not_contact: boolean;
  flags: string[];
  version: number;
}

export interface LeadListFilters {
  account?: number;
  source_list?: number;
  status?: number;
  channel?: string;
  country?: string;
  owner?: number;
  tag?: string;
  flag?: string;
  needs_review?: boolean;
  do_not_contact?: boolean;
  email_missing?: boolean;
  due_before?: string;
  q?: string;
  sort?: "-id" | "next_follow_up_on" | "-last_activity_at" | "full_name_norm";
  limit?: number;
  cursor?: string | null;
}

export interface LeadListResponse {
  items: LeadListRow[];
  next: string | null;
  estimated_total?: number;
}

export interface LeadFacetsResponse {
  by_status: Array<{ id: number; count: number }>;
  by_country: Array<{ code: string; count: number }>;
  by_owner: Array<{ id: number; count: number }>;
}

export interface SearchLeadItem {
  id: number;
  display_name: string;
  company_name: string | null;
  primary_email: string | null;
  primary_phone: string | null;
  overall_status_label: string | null;
}

export interface CreateLeadPayload {
  lead_type: "person" | "business" | "unknown";
  full_name?: string;
  first_name?: string;
  last_name?: string;
  job_title?: string;
  company_name?: string;
  email?: string;
  phone?: string;
  linkedin_url?: string;
  country_iso2?: string;
  city?: string;
  industry?: string;
  notes?: string;
  channel?: string;
  status_code?: string;
  account_id?: number;
  account_name?: string;
}

export interface CreateLeadResponse {
  id: number;
  action: "added" | "merged" | "review";
  lead: LeadListRow | null;
}

export type BulkLeadPayload =
  | { lead_ids: number[]; action: "set_owner"; owner_user_id: number | null }
  | { lead_ids: number[]; action: "set_account"; account_id: number | null }
  | { lead_ids: number[]; action: "add_tag"; tag: string }
  | { lead_ids: number[]; action: "remove_tag"; tag: string }
  | { lead_ids: number[]; action: "set_channel_status"; channel: string; status_id: number }
  | { lead_ids: number[]; action: "set_do_not_contact"; do_not_contact: boolean }
  | { lead_ids: number[]; action: "set_follow_up"; due_on: string; note?: string };

export interface BulkLeadResponse {
  updated: number;
  results: Array<{ id: number; ok: boolean; reason?: string }>;
}

export interface LeadCompanyDetail {
  id: number;
  name: string;
  website: string | null;
  website_domain: string | null;
  linkedin_slug: string | null;
  industry: string | null;
  city: string | null;
  country_iso2: string | null;
}

export interface LeadContactPoint {
  id: number;
  kind: "email" | "phone" | "whatsapp" | "instagram" | "facebook" | "website" | "other";
  value_norm: string;
  value_raw: string;
  label: string | null;
  is_primary: boolean;
  is_generic: boolean;
  is_strong: boolean;
  flags: string[];
}

export interface LeadChannelDetail {
  channel: string;
  status_id: number | null;
  status_code: string | null;
  status_label: string | null;
  status_color: string | null;
  status_raw: string | null;
  account_id: number | null;
  account_name: string | null;
  date_contacted: string | null;
  date_source: string | null;
  last_event_at: string | null;
}

export interface LeadFollowUpDetail {
  id: number;
  due_on: string;
  note: string | null;
  state: "open" | "done" | "skipped";
  created_at: string;
}

export interface LeadSourceDetail {
  id: number;
  source_list_id: number;
  source_list_name: string;
  source_file: string;
  sheet: string | null;
  source_row: number;
  batch_label: string | null;
  batch_date: string | null;
  created_at: string;
}

export interface LeadDetailResponse {
  id: number;
  lead_type: "person" | "business" | "unknown";
  full_name: string | null;
  first_name: string | null;
  last_name: string | null;
  display_name: string;
  job_title: string | null;
  linkedin_slug: string | null;
  country_iso2: string | null;
  city: string | null;
  area: string | null;
  region_state: string | null;
  industry: string | null;
  fit_tier: string | null;
  lead_strength: string | null;
  suggested_pitch: string | null;
  owner_user_id: number | null;
  account_id: number | null;
  overall_status: { id: number; code: string; label: string; color: string | null } | null;
  primary_email: string | null;
  primary_phone: string | null;
  do_not_contact: boolean;
  needs_review: boolean;
  flags: string[];
  custom: Record<string, unknown>;
  reply_text: string | null;
  notes: string | null;
  next_follow_up_on: string | null;
  last_activity_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  company: LeadCompanyDetail | null;
  contacts: LeadContactPoint[];
  channels: LeadChannelDetail[];
  tags: string[];
  open_follow_up: LeadFollowUpDetail | null;
  sources: LeadSourceDetail[];
  open_draft_count: number;
}

export interface TimelineItem {
  item_type: "interaction" | "activity";
  id: number;
  at: string;
  actor_name: string | null;
  channel?: string;
  direction?: "out" | "in" | "internal";
  kind?: "message" | "reply" | "note" | "meeting" | "call";
  body?: string | null;
  event_type?: string;
  sentence?: string;
}

export interface TimelineResponse {
  items: TimelineItem[];
  next: string | null;
}

export interface SavedMappingItem {
  mapping_id: string;
  version: number;
  header_fingerprint: string[];
  body: Record<string, unknown>;
  source: "db" | "bundled";
  updated_at: string | null;
}

export interface DryRunBatchResponse {
  added: number;
  merged: number;
  review: number;
  replayed: number;
  failed: number;
  skipped_existing_email?: number;
  skipped_emails?: string[];
  errors: Array<{ source_row: number; message: string }>;
}

export interface ImportBatchHistoryItem {
  id: number;
  source_list_id: number;
  source_list_name: string;
  mapping_id: string | null;
  file_name: string;
  file_sha256: string;
  sheet_name: string;
  mode: "initial" | "daily" | "manual";
  state: "committing" | "committed" | "failed" | "undone";
  started_by_name: string | null;
  rows_total: number;
  rows_added: number;
  rows_merged: number;
  rows_skipped: number;
  rows_failed: number;
  created_at: string;
  committed_at: string | null;
  undone_at: string | null;
}

export interface DraftQueueItem {
  id: number;
  lead_id: number;
  lead_display_name: string;
  company_name: string | null;
  country_iso2: string | null;
  rule_id: number | null;
  rule_name: string | null;
  status_after_send_id: number | null;
  template_id: number | null;
  template_name: string | null;
  max_len: number | null;
  account_id: number | null;
  account_name: string | null;
  channel: string;
  due_on: string;
  body: string;
  char_count: number;
  state: "draft" | "ready" | "sent" | "skipped";
  created_at: string;
  sent_at: string | null;
}

export interface DraftQueueResponse {
  items: DraftQueueItem[];
  next: string | null;
}

export interface FollowUpQueueItem {
  id: number;
  lead_id: number;
  lead_display_name: string;
  company_name: string | null;
  overall_status_label: string | null;
  account_id: number | null;
  account_name: string | null;
  owner_user_id: number | null;
  due_on: string;
  note: string | null;
  last_activity_at: string | null;
  created_at: string;
}

export interface FollowUpQueueResponse {
  items: FollowUpQueueItem[];
  next: string | null;
}

export interface DuplicateLeadSummary {
  id: number;
  display_name: string;
  company_name: string | null;
  primary_email: string | null;
  primary_phone: string | null;
  country_iso2: string | null;
  overall_status_label: string | null;
}

export interface DuplicateCandidateItem {
  id: number;
  reason: string;
  state: "open" | "merged" | "not_same";
  created_at: string;
  lead_a: DuplicateLeadSummary;
  lead_b: DuplicateLeadSummary;
}

export interface DuplicateListResponse {
  items: DuplicateCandidateItem[];
  next_cursor: string | null;
}

export interface DuplicateComparisonResponse {
  id: number;
  reason: string;
  state: "open" | "merged" | "not_same";
  created_at: string;
  lead_a: LeadDetailResponse;
  lead_b: LeadDetailResponse;
}

export interface ActivityLogItem {
  id: number;
  at: string;
  user_id: number | null;
  user_name: string | null;
  lead_id: number | null;
  lead_display_name: string | null;
  import_batch_id: number | null;
  event_type: string;
  field: string | null;
  sentence: string;
}

export interface ActivityLogResponse {
  items: ActivityLogItem[];
  next_cursor: string | null;
  actors: Array<{ id: number; name: string }>;
  event_types: string[];
}

export interface ChatUserItem {
  id: number;
  name: string;
  role: string;
}

export interface ChatMessageItem {
  id: number;
  channel_id: number;
  author_id: number | null;
  author_name: string;
  body: string;
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  lead: {
    id: number;
    display_name: string;
    company_name: string | null;
    overall_status_label: string | null;
  } | null;
  mentions: Array<{ user_id: number; name: string }>;
}

export interface ChatMessagesResponse {
  channel_id: number | null;
  messages: ChatMessageItem[];
  has_more: boolean;
  next_before_id: number | null;
  last_read_msg?: number;
  users?: ChatUserItem[];
}

export interface ActivityReportRow {
  period: string;
  account_id: number | null;
  account_name: string;
  requests_sent: number;
  messages_sent: number;
  replies: number;
  meetings: number;
  notes: number;
}

export interface FunnelReportRow {
  group_id: number;
  group_name: string;
  total_leads: number;
  contacted: number;
  replied: number;
  meeting: number;
  won: number;
  reply_rate_pct: number;
  meeting_rate_pct: number;
  win_rate_pct: number;
}

export interface LegacyActivityRow {
  account_id: number;
  account_name: string;
  day: string;
  requests_sent: number;
  accepted_or_messages_sent: number;
  meetings_booked: number;
  replied: number;
  left_on_seen: number;
  not_interested: number;
  flags: string[];
}

export interface ReportsResponse {
  from: string;
  to: string;
  granularity: "daily" | "weekly";
  timezone: string;
  activity: ActivityReportRow[];
  funnel_by_account: FunnelReportRow[];
  funnel_by_list: FunnelReportRow[];
  legacy_daily: LegacyActivityRow[];
}

// ---------- Phase 7: Admin Settings ----------

export interface AdminUserItem {
  id: number;
  email: string;
  name: string;
  role: "admin" | "manager" | "marketing";
  active: boolean;
  created_at: string;
}

export interface AdminAccountItem {
  id: number;
  name: string;
  platform: string;
  owner_user_id: number | null;
  daily_request_limit: number | null;
  weekly_request_limit: number | null;
  active: boolean;
  created_at: string;
  member_user_ids: number[];
}

export interface AdminStatusItem {
  id: number;
  code: string;
  label: string;
  sort_order: number;
  kind: "open" | "closed_positive" | "closed_negative" | "closed_soft" | "channel_blocked";
  color: string | null;
  usage_count: number;
}

export interface AdminStatusAliasItem {
  id: number;
  alias_norm: string;
  channel: string | null;
  status_id: number;
  status_label: string;
  confidence: "high" | "medium" | "low";
}

export interface AdminTemplateItem {
  id: number;
  name: string;
  channel: string;
  body: string;
  max_len: number | null;
  active: boolean;
}

export interface AdminRuleItem {
  id: number;
  name: string;
  priority: number;
  conditions: {
    channel?: string;
    status_codes?: string[];
    include_tags?: string[];
    exclude_tags?: string[];
    countries?: string[];
    fit_tiers?: string[];
    min_days_since_touch?: number;
    require_follow_up_due?: boolean;
  };
  template_id: number;
  template_name: string | null;
  template_channel: string | null;
  delay_days: number;
  status_after_send_id: number | null;
  status_after_send_label: string | null;
  active: boolean;
}

export interface AdminRuleTestResult {
  rule_id: number;
  rule_name: string;
  lead_id: number;
  lead_display_name: string;
  eligible: boolean;
  matched: boolean;
  reason: string;
  channel: string;
  rendered_body: string;
  char_count: number;
  max_len: number | null;
  exceeds_limit: boolean;
}

export interface AdminCustomFieldItem {
  id: number;
  key: string;
  label: string;
  type: "text" | "number" | "date" | "dropdown" | "tag";
  options: unknown;
}

export interface AdminTagItem {
  id: number;
  name: string;
  lead_count: number;
}

export interface StagedUploadItem {
  id: number;
  submitted_by: number;
  submitter_name: string;
  reviewed_by: number | null;
  reviewer_name: string | null;
  source_list_name: string;
  file_name: string;
  file_sha256: string;
  sheet_name: string;
  mapping_id: string | null;
  mode: "initial" | "daily" | "manual";
  rows_total: number;
  state: "pending" | "approved" | "rejected";
  reject_reason: string | null;
  import_batch_id: number | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface LinkedInProfileItem {
  id: number;
  name: string;
  platform: string;
  owner_user_id: number | null;
  owner_name: string | null;
  assigned_users: Array<{ id: number; name: string; role: string }>;
  profile_url: string | null;
  headline: string | null;
  notes: string | null;
  daily_request_limit: number | null;
  weekly_request_limit: number | null;
  active: boolean;
  created_at: string;
  leads_count: number;
  replies_count: number;
  drafts_count: number;
  follow_ups_due: number;
  daily_used: number;
  weekly_used: number;
}
