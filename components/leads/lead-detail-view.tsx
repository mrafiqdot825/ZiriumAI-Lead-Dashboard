"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  GitMerge,
  Mail,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  Phone,
  Plus,
  Send,
  ShieldAlert,
  SkipForward,
  Tag,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { useToast } from "@/components/providers/toast-provider";
import { recordRecentLead } from "@/components/shell/command-palette";
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuItem,
  EmptyState,
  ErrorState,
  PageHeader,
  StatusBadge,
  TableSkeleton,
  UnderlineTabs,
} from "@/components/ui";
import {
  apiFetch,
  useAddContact,
  useAddTag,
  useBootstrap,
  useCloseFollowUp,
  useDeleteContact,
  useDeleteLead,
  useEraseLead,
  useLeadDetail,
  useLeadTimeline,
  useLogInteraction,
  useMergeLead,
  usePatchLead,
  useRemoveTag,
  useSetFollowUp,
  useUpsertChannel,
} from "@/lib/api/queries";
import type { LeadDetailResponse } from "@/lib/api/types";
import { ALLOWED_CHANNELS } from "@/lib/leads/filters";

type DetailTab = "timeline" | "contacts" | "follow-ups" | "details";

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function LeadDetailView({ leadId }: { leadId: number }) {
  const router = useRouter();
  const toast = useToast();
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const { data: bootstrap } = useBootstrap();
  const canWrite = bootstrap?.user.role !== "marketing";
  const isAdmin = bootstrap?.user.role === "admin";

  const { data: lead, isLoading, error, refetch } = useLeadDetail(leadId);
  const [timelineCursor, setTimelineCursor] = useState<string | null>(null);
  const { data: timeline, isLoading: timelineLoading } = useLeadTimeline(
    leadId,
    timelineCursor,
  );

  const patchLead = usePatchLead(leadId);
  const upsertChannel = useUpsertChannel(leadId);
  const addContact = useAddContact(leadId);
  const deleteContact = useDeleteContact(leadId);
  const logInteraction = useLogInteraction(leadId);
  const setFollowUp = useSetFollowUp(leadId);
  const closeFollowUp = useCloseFollowUp(leadId);
  const addTag = useAddTag(leadId);
  const removeTag = useRemoveTag(leadId);
  const mergeLead = useMergeLead(leadId);
  const deleteLead = useDeleteLead(leadId);
  const eraseLead = useEraseLead(leadId);

  const [tab, setTab] = useState<DetailTab>("timeline");
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Edit profile state (If-Match concurrency)
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<Record<string, string | boolean>>({});
  const [conflictLead, setConflictLead] = useState<LeadDetailResponse | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Contacts form
  const [contactKind, setContactKind] = useState("email");
  const [contactValue, setContactValue] = useState("");
  const [contactConflictId, setContactConflictId] = useState<number | null>(null);

  // Channel form
  const [selectedChannel, setSelectedChannel] = useState("linkedin");
  const [channelStatusId, setChannelStatusId] = useState<string>("");
  const [channelAccountId, setChannelAccountId] = useState<string>("");

  // Compact Timeline composer
  const [intKind, setIntKind] = useState<"note" | "call" | "reply" | "meeting" | "message">("note");
  const [intChannel, setIntChannel] = useState("linkedin");
  const [intBody, setIntBody] = useState("");
  const [intStatusId, setIntStatusId] = useState<string>("");

  // Follow-up form
  const [fuDate, setFuDate] = useState("");
  const [fuNote, setFuNote] = useState("");

  // Tag & Merge & Delete/Erase
  const [newTag, setNewTag] = useState("");
  const [showMergeDialog, setShowMergeDialog] = useState(false);
  const [mergeDropId, setMergeDropId] = useState("");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showEraseModal, setShowEraseModal] = useState(false);
  const [eraseConfirmName, setEraseConfirmName] = useState("");

  useEffect(() => {
    if (lead) {
      recordRecentLead({
        id: lead.id,
        display_name: lead.display_name,
        company_name: lead.company?.name ?? null,
      });
    }
  }, [lead]);

  const statuses = bootstrap?.statuses ?? [];
  const accounts = bootstrap?.accounts ?? [];

  function startEditing(current: LeadDetailResponse) {
    setEditForm({
      display_name: current.display_name,
      full_name: current.full_name ?? "",
      job_title: current.job_title ?? "",
      company_name: current.company?.name ?? "",
      country_iso2: current.country_iso2 ?? "",
      city: current.city ?? "",
      industry: current.industry ?? "",
      fit_tier: current.fit_tier ?? "",
      notes: current.notes ?? "",
      reply_text: current.reply_text ?? "",
      do_not_contact: current.do_not_contact,
      needs_review: current.needs_review,
    });
    setConflictLead(null);
    setActionError(null);
    setEditing(true);
    setTab("details");
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!lead) return;
    setActionError(null);
    try {
      await patchLead.mutateAsync({
        version: lead.version,
        patch: editForm,
      });
      setEditing(false);
      toast.success("Lead profile updated.");
    } catch (err) {
      const apiErr = err as {
        status?: number;
        message?: string;
        body?: { current_lead?: LeadDetailResponse };
      };
      if (apiErr.status === 412 && apiErr.body?.current_lead) {
        setConflictLead(apiErr.body.current_lead);
        setActionError(
          "Someone else updated this lead while you were editing. Review latest values and save again.",
        );
        toast.warning("Conflict detected — review latest values before saving.");
      } else {
        const msg = apiErr.message ?? "Failed to update lead.";
        setActionError(msg);
        toast.error(msg);
      }
    }
  }

  async function handleLogInteraction(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    const direction =
      intKind === "reply" ? "in" : intKind === "note" ? "internal" : "out";
    try {
      await logInteraction.mutateAsync({
        channel: intChannel,
        direction,
        kind: intKind,
        body: intBody.trim() || undefined,
        status_id: intStatusId ? Number(intStatusId) : undefined,
      });
      setIntBody("");
      setIntStatusId("");
      toast.success("Interaction recorded on timeline.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to log interaction.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  async function handleAddContact(e: FormEvent) {
    e.preventDefault();
    if (!contactValue.trim()) return;
    setActionError(null);
    setContactConflictId(null);
    try {
      await addContact.mutateAsync({
        kind: contactKind,
        value: contactValue.trim(),
      });
      setContactValue("");
      toast.success("Contact added.");
    } catch (err) {
      const apiErr = err as {
        status?: number;
        message?: string;
        body?: { conflict_lead_id?: number };
      };
      if (apiErr.status === 409 && apiErr.body?.conflict_lead_id) {
        setContactConflictId(apiErr.body.conflict_lead_id);
      }
      const msg = apiErr.message ?? "Failed to add contact.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  async function handleChannelUpdate(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    try {
      await upsertChannel.mutateAsync({
        channel: selectedChannel,
        status_id: channelStatusId ? Number(channelStatusId) : undefined,
        account_id: channelAccountId ? Number(channelAccountId) : null,
      });
      toast.success(`Updated ${selectedChannel} channel.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Channel update failed.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  async function handleSetFollowUp(e: FormEvent) {
    e.preventDefault();
    if (!fuDate) return;
    setActionError(null);
    try {
      await setFollowUp.mutateAsync({
        due_on: fuDate,
        note: fuNote.trim() || undefined,
      });
      setFuDate("");
      setFuNote("");
      toast.success("Follow-up scheduled.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to schedule follow-up.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  async function handleAddTag(e: FormEvent) {
    e.preventDefault();
    if (!newTag.trim()) return;
    try {
      const clean = newTag.trim().toLowerCase();
      await addTag.mutateAsync(clean);
      setNewTag("");
      toast.success(`Added tag #${clean}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add tag.");
    }
  }

  async function handleMerge(dropId: number) {
    try {
      await mergeLead.mutateAsync(dropId);
      setMergeDropId("");
      setShowMergeDialog(false);
      setContactConflictId(null);
      toast.success(`Merged lead #${dropId} into this lead.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Merge failed.");
    }
  }

  async function handleSoftDelete() {
    const deletedName = lead?.display_name ?? `Lead #${leadId}`;
    try {
      await deleteLead.mutateAsync();
      setShowDeleteModal(false);
      toast.warning(`Deleted "${deletedName}".`, {
        title: "Lead deleted",
        action: {
          label: "Undo Delete",
          onClick: async () => {
            try {
              await apiFetch(`/api/v1/leads/${leadId}/restore`, { method: "POST" });
              toast.success(`Restored "${deletedName}".`);
              router.push(`/leads/${leadId}`);
            } catch {
              toast.error(`Could not restore "${deletedName}".`);
            }
          },
        },
      });
      router.push("/leads");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete lead.");
    }
  }

  async function handleErase() {
    const erasedName = lead?.display_name ?? `Lead #${leadId}`;
    try {
      await eraseLead.mutateAsync(eraseConfirmName.trim());
      setShowEraseModal(false);
      toast.warning(`Permanently erased "${erasedName}".`, {
        title: "Lead erased",
      });
      router.push("/leads");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to erase lead.");
    }
  }

  if (isLoading) return <TableSkeleton rows={6} />;
  if (error || !lead) {
    return (
      <ErrorState
        title="Could not load lead"
        message={error?.message ?? "Lead not found."}
        onRetry={() => void refetch()}
      />
    );
  }

  const openFollowUp = lead.open_follow_up;
  const ownerLabel = lead.owner_user_id
    ? bootstrap?.user.id === lead.owner_user_id
      ? bootstrap.user.name
      : `User #${lead.owner_user_id}`
    : "Unassigned";

  function triggerNextAction() {
    setTab("timeline");
    setTimeout(() => composerRef.current?.focus(), 40);
  }

  return (
    <div className="w-full space-y-5">
      {/* Header: Name, Company, Status, Owner, 1 Primary Next Action, "..." menu */}
      <PageHeader
        breadcrumbs={[
          { label: "Leads", href: "/leads" },
          { label: lead.display_name },
        ]}
        title={lead.display_name}
        badge={
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge
              label={lead.overall_status?.label ?? "Not contacted"}
              tone={undefined}
            />
            {lead.do_not_contact ? <StatusBadge label="Do Not Contact" tone="danger" /> : null}
            {lead.needs_review ? <StatusBadge label="Possible duplicate" tone="warning" /> : null}
          </div>
        }
        description={[
          lead.job_title,
          lead.company?.name,
          lead.country_iso2,
          `Owner: ${ownerLabel}`,
        ]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <>
            {canWrite ? (
              <Button variant="primary" size="md" onClick={triggerNextAction}>
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                {lead.overall_status?.code === "replied"
                  ? "Log reply"
                  : openFollowUp
                    ? "Log outreach"
                    : "Next action"}
              </Button>
            ) : null}

            {canWrite ? (
              <DropdownMenu
                trigger={({ toggle }) => (
                  <Button
                    variant="secondary"
                    size="icon"
                    aria-label="More lead actions"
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
                        close();
                        startEditing(lead);
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      Edit details
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => {
                        close();
                        setShowMergeDialog(true);
                      }}
                    >
                      <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
                      Merge another lead
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      destructive
                      onClick={() => {
                        close();
                        setShowDeleteModal(true);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Delete lead
                    </DropdownMenuItem>
                    {isAdmin ? (
                      <DropdownMenuItem
                        destructive
                        onClick={() => {
                          close();
                          setEraseConfirmName("");
                          setShowEraseModal(true);
                        }}
                      >
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        Permanently erase
                      </DropdownMenuItem>
                    ) : null}
                  </>
                )}
              </DropdownMenu>
            ) : null}
          </>
        }
      />

      {actionError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-2.5 text-xs text-[var(--status-danger-fg)]"
        >
          <span>{actionError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setActionError(null)}
            className="rounded p-0.5 hover:opacity-75"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* 4 Tabs: Timeline (default) · Contacts · Follow-ups · Details */}
      <UnderlineTabs
        ariaLabel="Lead detail sections"
        value={tab}
        onChange={setTab}
        options={[
          {
            value: "timeline",
            label: "Timeline",
            count: timeline?.items.length,
            icon: <MessageSquare className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "contacts",
            label: "Contacts",
            count: lead.contacts.length,
            icon: <Mail className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "follow-ups",
            label: "Follow-ups",
            count: openFollowUp ? 1 : 0,
            icon: <CalendarClock className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "details",
            label: "Details",
            icon: <FileText className="h-4 w-4" aria-hidden="true" />,
          },
        ]}
      />

      {/* TAB 1: TIMELINE */}
      {tab === "timeline" ? (
        <div className="space-y-4">
          {canWrite ? (
            <form
              onSubmit={handleLogInteraction}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { value: "note", label: "Note" },
                      { value: "call", label: "Call" },
                      { value: "reply", label: "Reply" },
                      { value: "meeting", label: "Meeting" },
                      { value: "message", label: "Message" },
                    ] as const
                  ).map((k) => (
                    <button
                      key={k.value}
                      type="button"
                      onClick={() => setIntKind(k.value)}
                      className={`h-7 cursor-pointer rounded-lg px-2.5 text-xs font-medium transition-colors ${
                        intKind === k.value
                          ? "bg-[var(--primary-soft)] text-[var(--primary)]"
                          : "text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]"
                      }`}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Interaction channel"
                    value={intChannel}
                    onChange={(e) => setIntChannel(e.target.value)}
                    className="h-8 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs capitalize text-[var(--foreground)]"
                  >
                    {ALLOWED_CHANNELS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Update status (optional)"
                    value={intStatusId}
                    onChange={(e) => setIntStatusId(e.target.value)}
                    className="h-8 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)]"
                  >
                    <option value="">Keep current status</option>
                    {statuses.map((s) => (
                      <option key={s.id} value={s.id}>
                        Set status: {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <textarea
                ref={composerRef}
                rows={2}
                value={intBody}
                onChange={(e) => setIntBody(e.target.value)}
                placeholder={`Log a ${intKind} for ${lead.display_name}…`}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
              />

              <div className="flex justify-end">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={logInteraction.isPending}
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  {logInteraction.isPending ? "Saving…" : `Log ${intKind}`}
                </Button>
              </div>
            </form>
          ) : null}

          {timelineLoading ? (
            <TableSkeleton rows={4} />
          ) : (timeline?.items ?? []).length === 0 ? (
            <EmptyState
              icon={<MessageSquare className="h-5 w-5" />}
              title="No timeline activity yet"
              description="Logged notes, replies, calls, and status changes will appear here."
            />
          ) : (
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
              <ul className="divide-y divide-[var(--border)]">
                {(timeline?.items ?? []).map((item) => {
                  const badgeLabel = item.kind ?? item.event_type ?? "activity";
                  const text = item.body ?? item.sentence ?? null;
                  return (
                    <li key={`${item.item_type}-${item.id}`} className="px-4 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <StatusBadge
                            label={badgeLabel}
                            tone={
                              item.kind === "reply"
                                ? "warning"
                                : item.kind === "meeting"
                                  ? "success"
                                  : "neutral"
                            }
                          />
                          {item.channel ? (
                            <span className="capitalize text-[var(--text-secondary)]">
                              {item.channel}
                            </span>
                          ) : null}
                          {item.actor_name ? (
                            <span className="text-[var(--text-secondary)]">
                              by <strong className="text-[var(--foreground)]">{item.actor_name}</strong>
                            </span>
                          ) : null}
                        </div>
                        <time className="text-[var(--text-muted)]">
                          {formatTimestamp(item.at)}
                        </time>
                      </div>
                      {text ? (
                        <p className="mt-1.5 whitespace-pre-wrap text-sm text-[var(--foreground)]">
                          {text}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {timeline?.next ? (
                <div className="border-t border-[var(--border)] p-3 text-center">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setTimelineCursor(timeline.next)}
                  >
                    Load older activity
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 2: CONTACTS */}
      {tab === "contacts" ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs">
            {lead.contacts.length === 0 ? (
              <EmptyState
                icon={<Phone className="h-5 w-5" />}
                title="No contact points yet"
                description="Add an email, phone, WhatsApp, or website below."
                className="border-0 py-6"
              />
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {lead.contacts.map((c) => (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge label={c.kind} tone="neutral" />
                      <span className="font-medium text-[var(--foreground)]">
                        {c.value_raw}
                      </span>
                      {c.is_primary ? <StatusBadge label="Primary" tone="info" /> : null}
                      {c.is_generic ? <StatusBadge label="Generic" tone="warning" /> : null}
                    </div>
                    {canWrite ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove contact ${c.value_raw}`}
                        disabled={deleteContact.isPending}
                        onClick={() => void deleteContact.mutateAsync(c.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--text-muted)] hover:text-[var(--status-danger-fg)]" />
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}

            {contactConflictId ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-fg)]">
                <span>
                  That contact already belongs to Lead #{contactConflictId}.
                </span>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/leads/${contactConflictId}`}
                    className="font-semibold underline"
                  >
                    View Lead #{contactConflictId}
                  </Link>
                  {canWrite ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void handleMerge(contactConflictId)}
                    >
                      Merge into this lead
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {canWrite ? (
              <form
                onSubmit={handleAddContact}
                className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4"
              >
                <select
                  aria-label="Contact type"
                  value={contactKind}
                  onChange={(e) => setContactKind(e.target.value)}
                  className="h-9 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs capitalize text-[var(--foreground)]"
                >
                  <option value="email">Email</option>
                  <option value="phone">Phone</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="website">Website</option>
                  <option value="instagram">Instagram</option>
                  <option value="facebook">Facebook</option>
                  <option value="other">Other</option>
                </select>
                <input
                  type="text"
                  value={contactValue}
                  onChange={(e) => setContactValue(e.target.value)}
                  placeholder="Enter email, phone, or URL…"
                  className="h-9 flex-1 min-w-48 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={addContact.isPending}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add contact
                </Button>
              </form>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* TAB 3: FOLLOW-UPS */}
      {tab === "follow-ups" ? (
        <div className="space-y-4">
          {openFollowUp ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs">
              <div>
                <div className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  <span className="text-sm font-semibold text-[var(--foreground)]">
                    Due {openFollowUp.due_on}
                  </span>
                  <StatusBadge label="Open" tone="info" />
                </div>
                {openFollowUp.note ? (
                  <p className="mt-1 text-sm text-[var(--text-secondary)]">
                    {openFollowUp.note}
                  </p>
                ) : null}
              </div>
              {canWrite ? (
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={closeFollowUp.isPending}
                    onClick={() =>
                      void closeFollowUp
                        .mutateAsync("done")
                        .then(() => toast.success("Follow-up marked done."))
                    }
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Done
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={closeFollowUp.isPending}
                    onClick={() =>
                      void closeFollowUp
                        .mutateAsync("skipped")
                        .then(() => toast.info("Follow-up skipped."))
                    }
                  >
                    <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
                    Skip
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <EmptyState
              icon={<Clock className="h-5 w-5" />}
              title="No open follow-up"
              description="Schedule a reminder below so this lead surfaces on Today when due."
            />
          )}

          {canWrite ? (
            <form
              onSubmit={handleSetFollowUp}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs space-y-3"
            >
              <h3 className="text-sm font-semibold text-[var(--foreground)]">
                {openFollowUp ? "Reschedule follow-up" : "Schedule follow-up"}
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="date"
                  required
                  value={fuDate}
                  onChange={(e) => setFuDate(e.target.value)}
                  className="h-9 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                />
                <input
                  type="text"
                  value={fuNote}
                  onChange={(e) => setFuNote(e.target.value)}
                  placeholder="Optional reminder note…"
                  className="h-9 flex-1 min-w-48 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                />
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={setFollowUp.isPending}
                >
                  Save follow-up
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}

      {/* TAB 4: DETAILS (Profile, Tags, Custom Fields, Channels, Collapsed Advanced) */}
      {tab === "details" ? (
        <div className="space-y-4">
          {/* Profile Card / Edit Form */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--foreground)]">
                Lead profile
              </h2>
              {canWrite && !editing ? (
                <Button variant="secondary" size="sm" onClick={() => startEditing(lead)}>
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit
                </Button>
              ) : null}
            </div>

            {conflictLead ? (
              <div className="rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-fg)]">
                <p className="font-semibold">
                  Version conflict (If-Match): latest server version is v{conflictLead.version}.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  onClick={() => startEditing(conflictLead)}
                >
                  Reload latest values
                </Button>
              </div>
            ) : null}

            {editing ? (
              <form onSubmit={handleSaveProfile} className="grid gap-3 sm:grid-cols-2">
                {[
                  { key: "display_name", label: "Display name" },
                  { key: "full_name", label: "Full name" },
                  { key: "job_title", label: "Job title" },
                  { key: "company_name", label: "Company" },
                  { key: "country_iso2", label: "Country (ISO2)" },
                  { key: "city", label: "City" },
                  { key: "industry", label: "Industry" },
                  { key: "fit_tier", label: "Fit tier" },
                ].map((f) => (
                  <label key={f.key} className="space-y-1 text-xs">
                    <span className="text-[var(--text-secondary)]">{f.label}</span>
                    <input
                      type="text"
                      value={String(editForm[f.key] ?? "")}
                      onChange={(e) =>
                        setEditForm((prev) => ({ ...prev, [f.key]: e.target.value }))
                      }
                      className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
                    />
                  </label>
                ))}
                <label className="sm:col-span-2 space-y-1 text-xs">
                  <span className="text-[var(--text-secondary)]">Notes</span>
                  <textarea
                    rows={3}
                    value={String(editForm.notes ?? "")}
                    onChange={(e) =>
                      setEditForm((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--background)] p-2.5 text-sm text-[var(--foreground)]"
                  />
                </label>
                <div className="sm:col-span-2 flex flex-wrap items-center gap-4 text-xs">
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(editForm.do_not_contact)}
                      onChange={(e) =>
                        setEditForm((prev) => ({
                          ...prev,
                          do_not_contact: e.target.checked,
                        }))
                      }
                    />
                    Do Not Contact
                  </label>
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(editForm.needs_review)}
                      onChange={(e) =>
                        setEditForm((prev) => ({
                          ...prev,
                          needs_review: e.target.checked,
                        }))
                      }
                    />
                    Flag as possible duplicate
                  </label>
                </div>
                <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                  <Button variant="secondary" size="sm" onClick={() => setEditing(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    disabled={patchLead.isPending}
                  >
                    {patchLead.isPending ? "Saving…" : "Save changes"}
                  </Button>
                </div>
              </form>
            ) : (
              <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">Company</dt>
                  <dd className="font-medium text-[var(--foreground)]">
                    {lead.company?.name ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">Job title</dt>
                  <dd className="font-medium text-[var(--foreground)]">
                    {lead.job_title ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">Location</dt>
                  <dd className="font-medium text-[var(--foreground)]">
                    {[lead.city, lead.country_iso2].filter(Boolean).join(", ") || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">Industry</dt>
                  <dd className="font-medium text-[var(--foreground)]">
                    {lead.industry ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">Owner</dt>
                  <dd className="font-medium text-[var(--foreground)]">{ownerLabel}</dd>
                </div>
                <div>
                  <dt className="text-xs text-[var(--text-secondary)]">Fit tier</dt>
                  <dd className="font-medium text-[var(--foreground)]">
                    {lead.fit_tier ?? "—"}
                  </dd>
                </div>
                {lead.notes ? (
                  <div className="sm:col-span-2 lg:col-span-3">
                    <dt className="text-xs text-[var(--text-secondary)]">Notes</dt>
                    <dd className="mt-0.5 whitespace-pre-wrap text-sm text-[var(--foreground)]">
                      {lead.notes}
                    </dd>
                  </div>
                ) : null}
              </dl>
            )}
          </section>

          {/* Tags */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
              <Tag className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              Tags
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {lead.tags.length === 0 ? (
                <span className="text-xs text-[var(--text-muted)]">No tags yet.</span>
              ) : (
                lead.tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-secondary)] px-2.5 py-0.5 text-xs font-medium text-[var(--foreground)]"
                  >
                    #{t}
                    {canWrite ? (
                      <button
                        type="button"
                        aria-label={`Remove tag ${t}`}
                        onClick={() => void removeTag.mutateAsync(t)}
                        className="ml-0.5 rounded-full hover:text-[var(--status-danger-fg)]"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : null}
                  </span>
                ))
              )}
            </div>
            {canWrite ? (
              <form onSubmit={handleAddTag} className="flex items-center gap-2">
                <input
                  type="text"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="Add a tag…"
                  className="h-8 w-56 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)]"
                />
                <Button type="submit" variant="secondary" size="sm" disabled={addTag.isPending}>
                  Add tag
                </Button>
              </form>
            ) : null}
          </section>

          {/* Per-channel statuses */}
          <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs space-y-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
              <UserCheck className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              Channel statuses
            </h2>
            {lead.channels.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No per-channel statuses recorded yet.
              </p>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {lead.channels.map((ch) => (
                  <div
                    key={ch.channel}
                    className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold capitalize text-[var(--foreground)]">
                        {ch.channel}
                      </p>
                      <p className="text-[var(--text-secondary)]">
                        {ch.account_name ?? "No account"}
                        {ch.date_contacted ? ` · Contacted ${ch.date_contacted}` : ""}
                      </p>
                    </div>
                    <StatusBadge label={ch.status_label ?? "Unset"} />
                  </div>
                ))}
              </div>
            )}
            {canWrite ? (
              <form
                onSubmit={handleChannelUpdate}
                className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3"
              >
                <select
                  aria-label="Channel"
                  value={selectedChannel}
                  onChange={(e) => setSelectedChannel(e.target.value)}
                  className="h-8 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs capitalize text-[var(--foreground)]"
                >
                  {ALLOWED_CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Channel status"
                  value={channelStatusId}
                  onChange={(e) => setChannelStatusId(e.target.value)}
                  className="h-8 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)]"
                >
                  <option value="">Select status…</option>
                  {statuses.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Channel account"
                  value={channelAccountId}
                  onChange={(e) => setChannelAccountId(e.target.value)}
                  className="h-8 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 text-xs text-[var(--foreground)]"
                >
                  <option value="">No account</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.platform})
                    </option>
                  ))}
                </select>
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  disabled={upsertChannel.isPending}
                >
                  Update channel
                </Button>
              </form>
            ) : null}
          </section>

          {/* Custom fields (if any) */}
          {lead.custom && Object.keys(lead.custom).length > 0 ? (
            <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs space-y-2">
              <h2 className="text-sm font-semibold text-[var(--foreground)]">
                Custom fields
              </h2>
              <dl className="grid gap-2 text-xs sm:grid-cols-2">
                {Object.entries(lead.custom).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-[var(--text-secondary)]">{k}</dt>
                    <dd className="font-medium text-[var(--foreground)]">
                      {String(v ?? "—")}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          {/* Collapsed-by-default Advanced section: raw data & source provenance */}
          <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              aria-expanded={showAdvanced}
              className="flex w-full cursor-pointer items-center justify-between px-5 py-3.5 text-left text-sm font-semibold text-[var(--foreground)] hover:bg-[var(--surface-hover)]"
            >
              <span>Advanced — Raw source data &amp; provenance</span>
              {showAdvanced ? (
                <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
              )}
            </button>

            {showAdvanced ? (
              <div className="border-t border-[var(--border)] p-5 space-y-4 text-xs">
                <dl className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <dt className="text-[var(--text-secondary)]">Lead ID / Version</dt>
                    <dd className="font-mono text-[var(--foreground)]">
                      #{lead.id} (v{lead.version})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-secondary)]">LinkedIn slug</dt>
                    <dd className="font-mono text-[var(--foreground)]">
                      {lead.linkedin_slug ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-secondary)]">Flags</dt>
                    <dd className="font-mono text-[var(--foreground)]">
                      {lead.flags.length > 0 ? lead.flags.join(", ") : "None"}
                    </dd>
                  </div>
                </dl>

                {lead.channels.some((c) => c.status_raw) ? (
                  <div>
                    <h3 className="mb-1.5 font-semibold text-[var(--foreground)]">
                      Raw channel statuses
                    </h3>
                    <ul className="space-y-1">
                      {lead.channels
                        .filter((c) => c.status_raw)
                        .map((c) => (
                          <li key={c.channel} className="font-mono text-[var(--text-secondary)]">
                            {c.channel}: &ldquo;{c.status_raw}&rdquo;
                          </li>
                        ))}
                    </ul>
                  </div>
                ) : null}

                <div>
                  <h3 className="mb-1.5 font-semibold text-[var(--foreground)]">
                    Import provenance ({lead.sources.length})
                  </h3>
                  {lead.sources.length === 0 ? (
                    <p className="text-[var(--text-muted)]">No source rows recorded.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {lead.sources.map((src) => (
                        <li
                          key={src.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2"
                        >
                          <span className="font-mono text-[var(--foreground)]">
                            {src.source_file}
                            {src.sheet ? ` / ${src.sheet}` : ""} · Row {src.source_row}
                          </span>
                          <Link
                            href={`/lists/${src.source_list_id}`}
                            className="font-medium text-[var(--primary)] hover:underline"
                          >
                            {src.source_list_name}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}
          </section>
        </div>
      ) : null}

      {/* Merge Dialog */}
      <ConfirmDialog
        open={showMergeDialog}
        onClose={() => setShowMergeDialog(false)}
        onConfirm={() => {
          const parsed = Number(mergeDropId);
          if (Number.isInteger(parsed) && parsed > 0) {
            void handleMerge(parsed);
          }
        }}
        title="Merge another lead into this lead"
        description="Enter the numeric ID of the duplicate lead to merge and retire into this record."
        confirmLabel="Merge lead"
        loading={mergeLead.isPending}
        disabled={!/^\d+$/.test(mergeDropId.trim())}
      >
        <input
          type="text"
          value={mergeDropId}
          onChange={(e) => setMergeDropId(e.target.value)}
          placeholder="Duplicate lead ID (e.g. 1042)"
          className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
        />
      </ConfirmDialog>

      {/* Soft Delete Modal (with Undo Delete toast) */}
      <ConfirmDialog
        open={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        onConfirm={() => void handleSoftDelete()}
        title={`Delete ${lead.display_name}?`}
        description="This soft-deletes the lead from active lists. You can immediately restore it using the Undo Delete toast."
        confirmLabel="Delete lead"
        destructive
        loading={deleteLead.isPending}
      />

      {/* Admin Hard Erase Modal */}
      <ConfirmDialog
        open={showEraseModal}
        onClose={() => setShowEraseModal(false)}
        onConfirm={() => void handleErase()}
        title="Permanently erase lead"
        description={
          <span className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-danger-fg)]" />
            <span>
              This cannot be undone. Type <strong>{lead.display_name}</strong> to confirm permanent erasure.
            </span>
          </span>
        }
        confirmLabel="Erase permanently"
        destructive
        loading={eraseLead.isPending}
        disabled={eraseConfirmName.trim() !== lead.display_name}
      >
        <input
          type="text"
          value={eraseConfirmName}
          onChange={(e) => setEraseConfirmName(e.target.value)}
          placeholder={lead.display_name}
          className="h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 text-sm text-[var(--foreground)]"
        />
      </ConfirmDialog>
    </div>
  );
}
