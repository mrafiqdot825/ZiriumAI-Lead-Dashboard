"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  FileEdit,
  Globe,
  Inbox,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Phone,
  RefreshCw,
  Save,
  SkipForward,
  Sparkles,
  ThumbsDown,
  Users,
  Video,
} from "lucide-react";
import { LinkedInIcon } from "@/components/icons/linkedin-icon";
import { useToast } from "@/components/providers/toast-provider";
import {
  Button,
  buttonClasses,
  DropdownMenu,
  DropdownMenuItem,
  EmptyState,
  ErrorState,
  PageHeader,
  SegmentedTabs,
  StatCard,
  StatusBadge,
  TableSkeleton,
} from "@/components/ui";
import {
  useBootstrap,
  useBulkLeads,
  useDraftAction,
  useDrafts,
  useFollowUps,
  useGenerateDrafts,
  useLeads,
  usePatchDraft,
  usePatchFollowUp,
  useSidebarCounts,
} from "@/lib/api/queries";
import type {
  DraftQueueItem,
  FollowUpQueueItem,
  LeadListRow,
} from "@/lib/api/types";

export type TodayTab = "all" | "replies" | "follow-ups" | "drafts";

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function ChannelIcon({
  channel,
  className = "h-4 w-4",
}: {
  channel?: string | null;
  className?: string;
}) {
  switch ((channel ?? "").toLowerCase()) {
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

function DraftActionRow({
  draft,
  canWrite,
  statuses,
}: {
  draft: DraftQueueItem;
  canWrite: boolean;
  statuses: Array<{ id: number; code: string; label: string }>;
}) {
  const toast = useToast();
  const patchDraft = usePatchDraft();
  const draftAction = useDraftAction();

  const [expanded, setExpanded] = useState(false);
  const [body, setBody] = useState(draft.body);
  const [copied, setCopied] = useState(false);
  const [statusAfterSend, setStatusAfterSend] = useState<string>(
    draft.status_after_send_id ? String(draft.status_after_send_id) : "",
  );
  const [nextFollowUp, setNextFollowUp] = useState("");

  const isDirty = body !== draft.body;
  const charCount = body.length;
  const overLimit = draft.max_len !== null && charCount > draft.max_len;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
      toast.success("Draft copied — send it manually, then click Mark Sent.");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not access clipboard. Expand Edit to copy manually.");
    }
  }

  async function handleSave() {
    try {
      await patchDraft.mutateAsync({ id: draft.id, body });
      toast.success("Draft updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save draft.");
    }
  }

  async function handleAction(action: "ready" | "skip" | "sent") {
    try {
      if (isDirty && action !== "skip") {
        await patchDraft.mutateAsync({ id: draft.id, body });
      }
      await draftAction.mutateAsync({
        id: draft.id,
        action,
        status_id: statusAfterSend ? Number(statusAfterSend) : null,
        next_follow_up_on: nextFollowUp || null,
      });
      if (action === "sent") toast.success("Marked sent and updated lead status.");
      else if (action === "ready") toast.success("Draft marked ready.");
      else toast.info("Draft skipped.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Action "${action}" failed.`);
    }
  }

  return (
    <li className="px-4 py-3 transition-colors hover:bg-[var(--surface-hover)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span
            title={draft.channel}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--surface-secondary)] text-[var(--text-secondary)]"
          >
            <ChannelIcon channel={draft.channel} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/leads/${draft.lead_id}`}
                className="truncate text-sm font-semibold text-[var(--foreground)] hover:text-[var(--primary)] hover:underline"
              >
                {draft.lead_display_name}
              </Link>
              {draft.company_name ? (
                <span className="truncate text-xs text-[var(--text-secondary)]">
                  · {draft.company_name}
                </span>
              ) : null}
              <StatusBadge
                label={draft.state === "ready" ? "Ready" : "Draft"}
                tone={draft.state === "ready" ? "success" : "info"}
              />
              {overLimit ? (
                <StatusBadge
                  label={`${charCount}/${draft.max_len} chars`}
                  tone="danger"
                />
              ) : null}
            </div>
            <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
              Draft due {draft.due_on}
              {draft.account_name ? ` · ${draft.account_name}` : ""}
              {draft.template_name ? ` · ${draft.template_name}` : ""}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* Primary button: Copy draft (or Mark Sent once copied & allowed) */}
          {copied && canWrite && !overLimit ? (
            <Button
              variant="primary"
              size="sm"
              disabled={draftAction.isPending}
              onClick={() => void handleAction("sent")}
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Mark Sent
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={() => void handleCopy()}>
              {copied ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy draft"}
            </Button>
          )}

          {/* Secondary actions in "..." menu */}
          <DropdownMenu
            trigger={({ toggle }) => (
              <Button
                variant="ghost"
                size="icon"
                aria-label={`More actions for ${draft.lead_display_name}`}
                onClick={toggle}
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          >
            {({ close }) => (
              <>
                <DropdownMenuItem
                  onClick={() => {
                    setExpanded((prev) => !prev);
                    close();
                  }}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  {expanded ? "Hide draft text" : canWrite ? "Edit draft" : "View draft"}
                </DropdownMenuItem>
                {canWrite ? (
                  <>
                    <DropdownMenuItem
                      disabled={overLimit || draftAction.isPending}
                      onClick={() => {
                        close();
                        void handleAction("sent");
                      }}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Mark Sent
                    </DropdownMenuItem>
                    {draft.state === "draft" ? (
                      <DropdownMenuItem
                        disabled={overLimit || draftAction.isPending}
                        onClick={() => {
                          close();
                          void handleAction("ready");
                        }}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Mark Ready
                      </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem
                      disabled={draftAction.isPending}
                      onClick={() => {
                        close();
                        void handleAction("skip");
                      }}
                    >
                      <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                      Skip draft
                    </DropdownMenuItem>
                  </>
                ) : null}
                <DropdownMenuItem
                  onClick={() => {
                    close();
                  }}
                >
                  <Link
                    href={`/leads/${draft.lead_id}`}
                    className="flex w-full items-center gap-2"
                  >
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    Open lead
                  </Link>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenu>
        </div>
      </div>

      {/* Expandable deterministic draft editor */}
      {expanded ? (
        <div className="mt-3 space-y-2.5 rounded-xl border border-[var(--border)] bg-[var(--background)] p-3">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span>
              Rule-based copy — copy and send manually outside the dashboard.
            </span>
            <span
              className={`font-medium tabular-nums ${
                overLimit ? "text-[var(--status-danger-fg)]" : ""
              }`}
            >
              {draft.max_len !== null
                ? `${charCount} / ${draft.max_len} chars`
                : `${charCount} chars`}
            </span>
          </div>
          <textarea
            rows={3}
            value={body}
            readOnly={!canWrite}
            onChange={(e) => setBody(e.target.value)}
            aria-label="Draft message text"
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] p-2.5 text-sm text-[var(--foreground)] focus:border-[var(--primary)] focus:outline-none"
          />
          {canWrite ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Status after sending"
                  value={statusAfterSend}
                  onChange={(e) => setStatusAfterSend(e.target.value)}
                  className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--foreground)]"
                >
                  <option value="">Default status after send</option>
                  {statuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  aria-label="Next follow-up date"
                  value={nextFollowUp}
                  onChange={(e) => setNextFollowUp(e.target.value)}
                  className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--foreground)]"
                />
              </div>
              <div className="flex items-center gap-2">
                {isDirty ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={patchDraft.isPending}
                    onClick={() => void handleSave()}
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    Save edit
                  </Button>
                ) : null}
                <Button
                  variant="primary"
                  size="sm"
                  disabled={overLimit || draftAction.isPending}
                  onClick={() => void handleAction("sent")}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark Sent
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function TodayView({
  initialTab = "all",
}: {
  initialTab?: TodayTab;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<TodayTab>(initialTab);

  const {
    data: bootstrap,
    isLoading: bootstrapLoading,
    error: bootstrapError,
    refetch: refetchBootstrap,
  } = useBootstrap();
  const {
    data: counts,
    isLoading: countsLoading,
    error: countsError,
    refetch: refetchCounts,
    isFetching: countsFetching,
  } = useSidebarCounts();

  const canWrite = bootstrap?.user.role !== "marketing";
  const statuses = bootstrap?.statuses ?? [];

  const repliedStatus = statuses.find((s) => s.code === "replied");
  const meetingAgreedStatus = statuses.find((s) => s.code === "meeting_agreed");
  const notInterestedStatus = statuses.find((s) => s.code === "not_interested");

  const {
    data: repliesData,
    isLoading: repliesLoading,
    refetch: refetchReplies,
  } = useLeads({
    status: repliedStatus?.id,
    sort: "-last_activity_at",
    limit: 30,
  });

  const {
    data: followUpsData,
    isLoading: followUpsLoading,
    refetch: refetchFollowUps,
  } = useFollowUps({});

  const {
    data: draftsData,
    isLoading: draftsLoading,
    refetch: refetchDrafts,
  } = useDrafts({ state: "active" });

  const {
    data: meetingsData,
    isLoading: meetingsLoading,
    refetch: refetchMeetings,
  } = useLeads({
    status: meetingAgreedStatus?.id,
    sort: "-last_activity_at",
    limit: 15,
  });

  const bulkAction = useBulkLeads();
  const patchFollowUp = usePatchFollowUp();
  const generateDrafts = useGenerateDrafts();

  const todayIso = new Date().toISOString().slice(0, 10);
  const todayPlus3 = addDaysIso(todayIso, 3);

  const replies: LeadListRow[] = useMemo(
    () => (repliedStatus ? (repliesData?.items ?? []) : []),
    [repliedStatus, repliesData?.items],
  );

  const dueFollowUps: FollowUpQueueItem[] = useMemo(
    () =>
      (followUpsData?.items ?? []).filter((item) => item.due_on <= todayIso),
    [followUpsData?.items, todayIso],
  );

  const activeDrafts: DraftQueueItem[] = useMemo(
    () =>
      (draftsData?.items ?? []).filter(
        (d) => d.state === "draft" || d.state === "ready",
      ),
    [draftsData?.items],
  );

  const upcomingMeetings: LeadListRow[] = useMemo(
    () => (meetingAgreedStatus ? (meetingsData?.items ?? []) : []),
    [meetingAgreedStatus, meetingsData?.items],
  );

  const totalLeads = counts?.total_leads ?? 0;
  const repliesCount = repliedStatus
    ? (counts?.by_status[String(repliedStatus.id)] ?? replies.length)
    : 0;
  const followUpsDueCount = counts?.follow_ups_due ?? dueFollowUps.length;
  const draftsDueCount = counts?.drafts_due_today ?? activeDrafts.length;
  const dueTodayTotal = followUpsDueCount + draftsDueCount;

  const meetingsThisWeekCount = statuses
    .filter((s) =>
      ["meeting_agreed", "meeting_done", "proposal_sent", "won"].includes(s.code),
    )
    .reduce((sum, s) => sum + (counts?.by_status[String(s.id)] ?? 0), 0);

  const isLoading =
    bootstrapLoading ||
    countsLoading ||
    repliesLoading ||
    followUpsLoading ||
    draftsLoading ||
    meetingsLoading;
  const error = bootstrapError ?? countsError;

  function refreshAll() {
    void refetchBootstrap();
    void refetchCounts();
    void refetchReplies();
    void refetchFollowUps();
    void refetchDrafts();
    void refetchMeetings();
  }

  async function handleGenerateDrafts() {
    try {
      const res = await generateDrafts.mutateAsync();
      toast.success(
        res.created > 0
          ? `Generated ${res.created} draft${res.created === 1 ? "" : "s"} for today.`
          : "All eligible leads already have drafts for today.",
      );
      void refetchDrafts();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to generate drafts.",
      );
    }
  }

  const showReplies = tab === "all" || tab === "replies";
  const showFollowUps = tab === "all" || tab === "follow-ups";
  const showDrafts = tab === "all" || tab === "drafts";
  const showMeetings = tab === "all";

  const visibleCount =
    (showReplies ? replies.length : 0) +
    (showFollowUps ? dueFollowUps.length : 0) +
    (showDrafts ? activeDrafts.length : 0) +
    (showMeetings ? upcomingMeetings.length : 0);

  return (
    <div className="w-full space-y-6">
      <PageHeader
        title="Today"
        description="Your prioritized outreach queue — handle replies first, then follow-ups, drafts, and meetings."
        actions={
          <>
            {canWrite ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={generateDrafts.isPending}
                onClick={() => void handleGenerateDrafts()}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {generateDrafts.isPending ? "Generating…" : "Generate drafts"}
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              onClick={refreshAll}
              disabled={countsFetching}
              aria-label="Refresh Today queue"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${countsFetching ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </>
        }
      />

      {/* Slim 4-card KPI strip (no heavy charts on Today) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Total leads"
          value={totalLeads}
          href="/leads"
          icon={<Users className="h-4 w-4" />}
        />
        <StatCard
          label="Replies waiting"
          value={repliesCount}
          onClick={() => setTab("replies")}
          highlight={repliesCount > 0 ? "warning" : "default"}
          icon={<Inbox className="h-4 w-4" />}
        />
        <StatCard
          label="Due today"
          value={dueTodayTotal}
          sublabel={`${followUpsDueCount} follow-ups · ${draftsDueCount} drafts`}
          onClick={() => setTab("follow-ups")}
          highlight={dueTodayTotal > 0 ? "info" : "default"}
          icon={<CalendarClock className="h-4 w-4" />}
        />
        <StatCard
          label="Meetings pipeline"
          value={meetingsThisWeekCount}
          href="/leads?view=meetings"
          highlight={meetingsThisWeekCount > 0 ? "success" : "default"}
          icon={<Video className="h-4 w-4" />}
        />
      </div>

      {/* Segmented control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="Today queue filter"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: "all",
              label: "All",
              count:
                replies.length +
                dueFollowUps.length +
                activeDrafts.length +
                upcomingMeetings.length,
            },
            { value: "replies", label: "Replies", count: replies.length },
            {
              value: "follow-ups",
              label: "Follow-ups",
              count: dueFollowUps.length,
            },
            { value: "drafts", label: "Drafts", count: activeDrafts.length },
          ]}
        />
      </div>

      {/* Main prioritized queue */}
      {error ? (
        <ErrorState message={error.message} onRetry={refreshAll} />
      ) : isLoading ? (
        <TableSkeleton rows={5} />
      ) : visibleCount === 0 ? (
        <EmptyState
          icon={<CheckCircle2 className="h-5 w-5 text-[var(--status-success-fg)]" />}
          title="You're all caught up"
          description="There are no replies waiting, follow-ups due, or drafts pending in this view."
          action={
            <Link
              href="/leads"
              className={buttonClasses({ variant: "secondary", size: "sm" })}
            >
              Browse Leads
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        />
      ) : (
        <div className="space-y-5">
          {/* 1. Replies Waiting */}
          {showReplies && replies.length > 0 ? (
            <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
              <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-secondary)]/60 px-4 py-2.5">
                <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <Inbox className="h-3.5 w-3.5 text-[var(--status-warning-fg)]" aria-hidden="true" />
                  Replies waiting
                </h2>
                <StatusBadge label={`${replies.length}`} tone="warning" />
              </div>
              <ul className="divide-y divide-[var(--border)]">
                {replies.map((lead) => (
                  <li
                    key={lead.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]">
                        <Inbox className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/leads/${lead.id}`}
                            className="truncate text-sm font-semibold text-[var(--foreground)] hover:text-[var(--primary)] hover:underline"
                          >
                            {lead.display_name}
                          </Link>
                          {lead.company_name ? (
                            <span className="truncate text-xs text-[var(--text-secondary)]">
                              · {lead.company_name}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                          Replied — waiting for your response or next step
                          {lead.primary_email ? ` · ${lead.primary_email}` : ""}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <Link
                        href={`/leads/${lead.id}`}
                        className={buttonClasses({ variant: "primary", size: "sm" })}
                      >
                        Reply
                      </Link>
                      {canWrite ? (
                        <DropdownMenu
                          trigger={({ toggle }) => (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`More actions for ${lead.display_name}`}
                              onClick={toggle}
                            >
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          )}
                        >
                          {({ close }) => (
                            <>
                              {meetingAgreedStatus ? (
                                <DropdownMenuItem
                                  disabled={bulkAction.isPending}
                                  onClick={() => {
                                    close();
                                    void bulkAction
                                      .mutateAsync({
                                        lead_ids: [lead.id],
                                        action: "set_channel_status",
                                        channel: "linkedin",
                                        status_id: meetingAgreedStatus.id,
                                      })
                                      .then(() =>
                                        toast.success("Moved to Meeting Agreed."),
                                      );
                                  }}
                                >
                                  <Video className="h-3.5 w-3.5" aria-hidden="true" />
                                  Move to Meeting
                                </DropdownMenuItem>
                              ) : null}
                              <DropdownMenuItem
                                disabled={bulkAction.isPending}
                                onClick={() => {
                                  close();
                                  void bulkAction
                                    .mutateAsync({
                                      lead_ids: [lead.id],
                                      action: "set_follow_up",
                                      due_on: todayPlus3,
                                      note: "Follow up on reply",
                                    })
                                    .then(() =>
                                      toast.success("Follow-up scheduled for +3 days."),
                                    );
                                }}
                              >
                                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                                Follow-up +3 days
                              </DropdownMenuItem>
                              {notInterestedStatus ? (
                                <DropdownMenuItem
                                  destructive
                                  disabled={bulkAction.isPending}
                                  onClick={() => {
                                    close();
                                    void bulkAction
                                      .mutateAsync({
                                        lead_ids: [lead.id],
                                        action: "set_channel_status",
                                        channel: "linkedin",
                                        status_id: notInterestedStatus.id,
                                      })
                                      .then(() =>
                                        toast.info("Marked Not Interested."),
                                      );
                                  }}
                                >
                                  <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                                  Not Interested
                                </DropdownMenuItem>
                              ) : null}
                            </>
                          )}
                        </DropdownMenu>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {/* 2. Follow-ups Due */}
          {showFollowUps && dueFollowUps.length > 0 ? (
            <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
              <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-secondary)]/60 px-4 py-2.5">
                <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <CalendarClock className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                  Follow-ups due
                </h2>
                <StatusBadge label={`${dueFollowUps.length}`} tone="info" />
              </div>
              <ul className="divide-y divide-[var(--border)]">
                {dueFollowUps.map((item) => {
                  const isOverdue = item.due_on < todayIso;
                  return (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-hover)]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            isOverdue
                              ? "bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)]"
                              : "bg-[var(--surface-secondary)] text-[var(--text-secondary)]"
                          }`}
                        >
                          {isOverdue ? (
                            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <CalendarClock className="h-4 w-4" aria-hidden="true" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/leads/${item.lead_id}`}
                              className="truncate text-sm font-semibold text-[var(--foreground)] hover:text-[var(--primary)] hover:underline"
                            >
                              {item.lead_display_name}
                            </Link>
                            {item.company_name ? (
                              <span className="truncate text-xs text-[var(--text-secondary)]">
                                · {item.company_name}
                              </span>
                            ) : null}
                            <StatusBadge
                              label={isOverdue ? `Overdue (${item.due_on})` : "Due today"}
                              tone={isOverdue ? "danger" : "warning"}
                            />
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                            {item.note ? item.note : "Scheduled follow-up"}
                            {item.account_name ? ` · ${item.account_name}` : ""}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {canWrite ? (
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={patchFollowUp.isPending}
                            onClick={() =>
                              void patchFollowUp
                                .mutateAsync({ id: item.id, state: "done" })
                                .then(() => toast.success("Follow-up completed."))
                            }
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            Done
                          </Button>
                        ) : (
                          <Link
                            href={`/leads/${item.lead_id}`}
                            className={buttonClasses({ variant: "secondary", size: "sm" })}
                          >
                            Open
                          </Link>
                        )}

                        {canWrite ? (
                          <DropdownMenu
                            trigger={({ toggle }) => (
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`More actions for ${item.lead_display_name}`}
                                onClick={toggle}
                              >
                                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                              </Button>
                            )}
                          >
                            {({ close }) => (
                              <>
                                <DropdownMenuItem
                                  disabled={patchFollowUp.isPending}
                                  onClick={() => {
                                    close();
                                    void patchFollowUp
                                      .mutateAsync({
                                        id: item.id,
                                        snooze_to: todayPlus3,
                                      })
                                      .then(() => toast.info("Snoozed +3 days."));
                                  }}
                                >
                                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                  Snooze +3 days
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  disabled={patchFollowUp.isPending}
                                  onClick={() => {
                                    close();
                                    void patchFollowUp
                                      .mutateAsync({ id: item.id, state: "skipped" })
                                      .then(() => toast.info("Follow-up skipped."));
                                  }}
                                >
                                  <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                                  Skip
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={close}>
                                  <Link
                                    href={`/leads/${item.lead_id}`}
                                    className="flex w-full items-center gap-2"
                                  >
                                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    Open lead
                                  </Link>
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenu>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {/* 3. Drafts Ready */}
          {showDrafts && activeDrafts.length > 0 ? (
            <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
              <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-secondary)]/60 px-4 py-2.5">
                <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <FileEdit className="h-3.5 w-3.5 text-[var(--primary)]" aria-hidden="true" />
                  Drafts ready
                </h2>
                <StatusBadge label={`${activeDrafts.length}`} tone="info" />
              </div>
              <ul className="divide-y divide-[var(--border)]">
                {activeDrafts.map((draft) => (
                  <DraftActionRow
                    key={draft.id}
                    draft={draft}
                    canWrite={canWrite}
                    statuses={statuses}
                  />
                ))}
              </ul>
            </section>
          ) : null}

          {/* 4. Upcoming Meetings */}
          {showMeetings && upcomingMeetings.length > 0 ? (
            <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
              <div className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--surface-secondary)]/60 px-4 py-2.5">
                <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <Video className="h-3.5 w-3.5 text-[var(--status-success-fg)]" aria-hidden="true" />
                  Upcoming meetings
                </h2>
                <Link
                  href="/leads?view=meetings"
                  className="text-xs font-medium text-[var(--primary)] hover:underline"
                >
                  View pipeline
                </Link>
              </div>
              <ul className="divide-y divide-[var(--border)]">
                {upcomingMeetings.map((lead) => (
                  <li
                    key={lead.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[var(--surface-hover)]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--status-success-bg)] text-[var(--status-success-fg)]">
                        <Video className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/leads/${lead.id}`}
                            className="truncate text-sm font-semibold text-[var(--foreground)] hover:text-[var(--primary)] hover:underline"
                          >
                            {lead.display_name}
                          </Link>
                          {lead.company_name ? (
                            <span className="truncate text-xs text-[var(--text-secondary)]">
                              · {lead.company_name}
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-0.5 truncate text-xs text-[var(--text-secondary)]">
                          Meeting agreed
                          {lead.next_follow_up_on
                            ? ` · Next follow-up ${lead.next_follow_up_on}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <Link
                      href={`/leads/${lead.id}`}
                      className={buttonClasses({ variant: "secondary", size: "sm" })}
                    >
                      Open
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
