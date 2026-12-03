"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CalendarClock,
  CalendarPlus,
  Check,
  Clock,
  GitMerge,
  Mail,
  MessageSquare,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  SkipForward,
  Tag,
  Trash2,
  X,
} from "lucide-react";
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
import { useToast } from "@/components/providers/toast-provider";
import { ALLOWED_CHANNELS } from "@/lib/leads/filters";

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
  const { data: bootstrap } = useBootstrap();
  const canWrite = bootstrap?.user.role !== "marketing";
  const isAdmin = bootstrap?.user.role === "admin";

  // Parallel load: detail paints first, timeline fills right after
  const { data: lead, isLoading, error, refetch } = useLeadDetail(leadId);
  const [timelineCursor, setTimelineCursor] = useState<string | null>(null);
  const { data: timeline, isLoading: timelineLoading } = useLeadTimeline(leadId, timelineCursor);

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

  // Local edit draft (initialized on edit toggle)
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<Record<string, string | boolean>>({});
  const [conflictLead, setConflictLead] = useState<LeadDetailResponse | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Contacts form
  const [contactKind, setContactKind] = useState("email");
  const [contactValue, setContactValue] = useState("");
  const [contactConflictId, setContactConflictId] = useState<number | null>(null);

  // Channel form
  const [selectedChannel, setSelectedChannel] = useState("linkedin");
  const [channelStatusId, setChannelStatusId] = useState<string>("");
  const [channelAccountId, setChannelAccountId] = useState<string>("");

  // Interaction form
  const [intKind, setIntKind] = useState<"message" | "reply" | "note" | "meeting" | "call">("message");
  const [intChannel, setIntChannel] = useState("linkedin");
  const [intBody, setIntBody] = useState("");
  const [intStatusId, setIntStatusId] = useState<string>("");

  // Follow-up form
  const [fuDate, setFuDate] = useState("");
  const [fuNote, setFuNote] = useState("");

  // Tag & Merge & Erase
  const [newTag, setNewTag] = useState("");
  const [mergeDropId, setMergeDropId] = useState("");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showEraseModal, setShowEraseModal] = useState(false);
  const [eraseConfirmName, setEraseConfirmName] = useState("");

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
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!lead) return;
    setActionError(null);
    setFeedback(null);

    try {
      await patchLead.mutateAsync({
        version: lead.version,
        patch: editForm,
      });
      setEditing(false);
      setFeedback("Lead updated.");
      toast.success("Lead profile updated.");
    } catch (err) {
      const apiErr = err as { status?: number; message?: string; body?: { current_lead?: LeadDetailResponse } };
      if (apiErr.status === 412 && apiErr.body?.current_lead) {
        setConflictLead(apiErr.body.current_lead);
        setActionError("Someone else updated this lead while you were editing. Review latest values and save again.");
        toast.warning("Conflict detected — review latest lead values before saving.");
      } else {
        const msg = apiErr.message ?? "Failed to update lead.";
        setActionError(msg);
        toast.error(msg);
      }
    }
  }

  async function handleChannelUpdate(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setFeedback(null);
    try {
      await upsertChannel.mutateAsync({
        channel: selectedChannel,
        status_id: channelStatusId ? Number(channelStatusId) : undefined,
        account_id: channelAccountId ? Number(channelAccountId) : null,
      });
      setFeedback(`Updated ${selectedChannel} channel.`);
      toast.success(`Updated ${selectedChannel} channel status.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Channel update failed.";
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
      await addContact.mutateAsync({ kind: contactKind, value: contactValue.trim() });
      setContactValue("");
      setFeedback("Contact added.");
      toast.success("Contact added to lead.");
    } catch (err) {
      const apiErr = err as { status?: number; message?: string; body?: { conflict_lead_id?: number } };
      if (apiErr.status === 409 && apiErr.body?.conflict_lead_id) {
        setContactConflictId(apiErr.body.conflict_lead_id);
      }
      const msg = apiErr.message ?? "Failed to add contact.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  async function handleLogInteraction(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setFeedback(null);
    const direction = intKind === "reply" ? "in" : intKind === "note" ? "internal" : "out";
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
      setFeedback("Interaction logged.");
      toast.success("Interaction recorded on timeline.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to log interaction.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  async function handleSetFollowUp(e: FormEvent) {
    e.preventDefault();
    if (!fuDate) return;
    setActionError(null);
    try {
      await setFollowUp.mutateAsync({ due_on: fuDate, note: fuNote.trim() || undefined });
      setFuDate("");
      setFuNote("");
      setFeedback("Follow-up scheduled.");
      toast.success("Follow-up reminder scheduled.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to set follow-up.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  async function handleAddTag(e: FormEvent) {
    e.preventDefault();
    if (!newTag.trim()) return;
    setActionError(null);
    try {
      const tagName = newTag.trim().toLowerCase();
      await addTag.mutateAsync(tagName);
      setNewTag("");
      toast.success(`Added tag #${tagName}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to add tag.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  async function handleMerge(dropId: number) {
    setActionError(null);
    try {
      await mergeLead.mutateAsync(dropId);
      setMergeDropId("");
      setContactConflictId(null);
      setFeedback(`Merged lead #${dropId} into this lead.`);
      toast.success(`Merged lead #${dropId} into this lead.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Merge failed.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  async function handleSoftDelete() {
    const deletedName = lead?.display_name ?? `Lead #${leadId}`;
    try {
      await deleteLead.mutateAsync();
      setShowDeleteModal(false);
      toast.warning(`Deleted "${deletedName}".`, {
        title: "Lead soft-deleted",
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
      const msg = err instanceof Error ? err.message : "Failed to delete lead.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  async function handleErase(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    const erasedName = lead?.display_name ?? `Lead #${leadId}`;
    try {
      await eraseLead.mutateAsync(eraseConfirmName.trim());
      setShowEraseModal(false);
      toast.warning(`Permanently erased "${erasedName}".`, { title: "Lead erased" });
      router.push("/leads");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erase failed.";
      setActionError(msg);
      toast.error(msg);
    }
  }

  if (isLoading) {
    return (
      <div className="w-full space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-slate-200" />
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="h-96 animate-pulse rounded-xl bg-white lg:col-span-2" />
          <div className="h-96 animate-pulse rounded-xl bg-white" />
        </div>
      </div>
    );
  }

  if (error || !lead) {
    return (
      <div className="w-full rounded-xl border border-red-200 bg-white p-6 text-sm text-red-700">
        <p className="font-semibold">{error?.message ?? "Lead not found."}</p>
        <Link href="/leads" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-cyan-deep underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Lead Register
        </Link>
      </div>
    );
  }

  const matchingAccounts = accounts.filter((a) => a.platform === selectedChannel);

  return (
    <div className="w-full space-y-5">
      {/* Top breadcrumb & header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link
            href="/leads"
            className="inline-flex items-center gap-1 text-xs font-medium text-brand-cyan-deep hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Lead Register
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {lead.display_name}
            </h1>
            <span className="rounded-full bg-[var(--surface-secondary)] px-2.5 py-0.5 text-xs font-medium capitalize text-foreground">
              {lead.lead_type}
            </span>
            {lead.overall_status ? (
              <span
                className="rounded-full px-2.5 py-0.5 text-xs font-semibold text-white"
                style={{ backgroundColor: lead.overall_status.color || "var(--brand-cyan)" }}
              >
                {lead.overall_status.label}
              </span>
            ) : null}
            {lead.do_not_contact ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-800">
                <Ban className="h-3 w-3" aria-hidden="true" />
                Do Not Contact
              </span>
            ) : null}
            {lead.needs_review ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                Needs Review
              </span>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Lead #{lead.id} · v{lead.version}
            {lead.company ? ` · ${lead.company.name}` : ""}
            {lead.job_title ? ` · ${lead.job_title}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canWrite && !editing ? (
            <button
              type="button"
              onClick={() => startEditing(lead)}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-3.5 text-xs font-semibold text-white transition hover:bg-brand-cyan-deep"
            >
              <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Edit Profile
            </button>
          ) : null}
          {canWrite ? (
            <button
              type="button"
              onClick={() => setShowDeleteModal(true)}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3 text-xs font-medium text-red-700 transition hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Delete
            </button>
          ) : null}
          {isAdmin ? (
            <button
              type="button"
              onClick={() => {
                setEraseConfirmName("");
                setShowEraseModal(true);
              }}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-300 bg-red-50 px-3 text-xs font-semibold text-red-800 transition hover:bg-red-100"
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Erase (Privacy)
            </button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
          {feedback}
        </div>
      ) : null}
      {actionError ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
          <p>{actionError}</p>
          {conflictLead ? (
            <button
              type="button"
              onClick={() => {
                void refetch();
                startEditing(conflictLead);
              }}
              className="mt-1 font-semibold underline"
            >
              Reload latest version (v{conflictLead.version})
            </button>
          ) : null}
          {contactConflictId ? (
            <div className="mt-2 flex items-center gap-2">
              <Link
                href={`/leads/${contactConflictId}`}
                className="font-semibold underline"
              >
                View lead #{contactConflictId}
              </Link>
              <button
                type="button"
                onClick={() => void handleMerge(contactConflictId)}
                className="rounded bg-red-700 px-2 py-0.5 font-semibold text-white hover:bg-red-800"
              >
                Merge #{contactConflictId} into this lead
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left column: Profile, Channels, Interaction Logger, Timeline */}
        <div className="space-y-5 lg:col-span-2">
          {/* Profile / Notes Card */}
          <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-foreground">Profile &amp; Notes</h2>
            {editing ? (
              <form onSubmit={handleSaveProfile} className="mt-3 space-y-3 text-sm">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs">
                    <span className="font-medium text-foreground">Display Name</span>
                    <input
                      value={String(editForm.display_name ?? "")}
                      onChange={(e) => setEditForm((f) => ({ ...f, display_name: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="font-medium text-foreground">Company</span>
                    <input
                      value={String(editForm.company_name ?? "")}
                      onChange={(e) => setEditForm((f) => ({ ...f, company_name: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="font-medium text-foreground">Job Title</span>
                    <input
                      value={String(editForm.job_title ?? "")}
                      onChange={(e) => setEditForm((f) => ({ ...f, job_title: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="font-medium text-foreground">Country (ISO2)</span>
                    <input
                      maxLength={2}
                      value={String(editForm.country_iso2 ?? "")}
                      onChange={(e) => setEditForm((f) => ({ ...f, country_iso2: e.target.value.toUpperCase() }))}
                      className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm uppercase"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="font-medium text-foreground">City</span>
                    <input
                      value={String(editForm.city ?? "")}
                      onChange={(e) => setEditForm((f) => ({ ...f, city: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="font-medium text-foreground">Industry</span>
                    <input
                      value={String(editForm.industry ?? "")}
                      onChange={(e) => setEditForm((f) => ({ ...f, industry: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
                    />
                  </label>
                </div>

                <label className="block text-xs">
                  <span className="font-medium text-foreground">Notes</span>
                  <textarea
                    rows={3}
                    value={String(editForm.notes ?? "")}
                    onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
                  />
                </label>

                <label className="block text-xs">
                  <span className="font-medium text-foreground">Latest Reply Text</span>
                  <textarea
                    rows={2}
                    value={String(editForm.reply_text ?? "")}
                    onChange={(e) => setEditForm((f) => ({ ...f, reply_text: e.target.value }))}
                    className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm"
                  />
                </label>

                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(editForm.do_not_contact)}
                      onChange={(e) => setEditForm((f) => ({ ...f, do_not_contact: e.target.checked }))}
                    />
                    Do not contact
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={Boolean(editForm.needs_review)}
                      onChange={(e) => setEditForm((f) => ({ ...f, needs_review: e.target.checked }))}
                    />
                    Needs review
                  </label>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={patchLead.isPending}
                    className="inline-flex items-center gap-1 rounded-lg bg-brand-cyan px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-60"
                  >
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                    {patchLead.isPending ? "Saving…" : "Save changes"}
                  </button>
                </div>
              </form>
            ) : (
              <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-[var(--text-secondary)]">Company</dt>
                  <dd className="mt-0.5 font-medium text-foreground">{lead.company?.name ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-[var(--text-secondary)]">Job Title</dt>
                  <dd className="mt-0.5 font-medium text-foreground">{lead.job_title ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-[var(--text-secondary)]">Location</dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    {[lead.city, lead.country_iso2].filter(Boolean).join(", ") || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-secondary)]">Industry / Tier</dt>
                  <dd className="mt-0.5 font-medium text-foreground">
                    {[lead.industry, lead.fit_tier].filter(Boolean).join(" · ") || "—"}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[var(--text-secondary)]">Notes</dt>
                  <dd className="mt-0.5 whitespace-pre-wrap text-foreground">{lead.notes ?? "—"}</dd>
                </div>
                {lead.reply_text ? (
                  <div className="sm:col-span-2 rounded-lg bg-emerald-50 p-3">
                    <dt className="font-semibold text-emerald-900">Pasted Reply</dt>
                    <dd className="mt-1 whitespace-pre-wrap text-emerald-950">{lead.reply_text}</dd>
                  </div>
                ) : null}
              </dl>
            )}
          </section>

          {/* Per-channel statuses */}
          <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Channel Statuses</h2>
            {lead.channels.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {lead.channels.map((ch) => (
                  <div
                    key={ch.channel}
                    className="flex items-center justify-between rounded-lg border border-[var(--border)] px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-semibold capitalize text-foreground">{ch.channel}</p>
                      <p className="text-[var(--text-secondary)]">
                        {ch.account_name ? `via ${ch.account_name}` : "No account"}
                        {ch.date_contacted ? ` · ${ch.date_contacted}` : ""}
                      </p>
                    </div>
                    <span
                      className="rounded-full px-2 py-0.5 font-medium text-white"
                      style={{ backgroundColor: ch.status_color || "var(--brand-cyan)" }}
                    >
                      {ch.status_label ?? ch.status_raw ?? "Unset"}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">No channel activity recorded yet.</p>
            )}

            {canWrite ? (
              <form onSubmit={handleChannelUpdate} className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3 text-xs">
                <select
                  aria-label="Channel"
                  value={selectedChannel}
                  onChange={(e) => {
                    setSelectedChannel(e.target.value);
                    setChannelAccountId("");
                  }}
                  className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 capitalize"
                >
                  {ALLOWED_CHANNELS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <select
                  aria-label="Channel status"
                  value={channelStatusId}
                  onChange={(e) => setChannelStatusId(e.target.value)}
                  className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                >
                  <option value="">Select status…</option>
                  {statuses.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
                {matchingAccounts.length > 0 ? (
                  <select
                    aria-label="Channel account"
                    value={channelAccountId}
                    onChange={(e) => setChannelAccountId(e.target.value)}
                    className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  >
                    <option value="">(Account optional)</option>
                    {matchingAccounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                ) : null}
                <button
                  type="submit"
                  disabled={!channelStatusId || upsertChannel.isPending}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-3 font-semibold text-white transition hover:bg-brand-cyan-deep disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Update Channel
                </button>
              </form>
            ) : null}
          </section>

          {/* Log Interaction (manual record only — never sends) */}
          {canWrite ? (
            <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-foreground">Record Interaction</h2>
                <span className="text-[11px] text-[var(--text-secondary)]">
                  Logs manual activity only (never sends messages)
                </span>
              </div>
              <form onSubmit={handleLogInteraction} className="space-y-2.5 text-xs">
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Interaction kind"
                    value={intKind}
                    onChange={(e) => setIntKind(e.target.value as typeof intKind)}
                    className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  >
                    <option value="message">Message sent (manual)</option>
                    <option value="reply">Reply received</option>
                    <option value="note">Internal note</option>
                    <option value="call">Phone call</option>
                    <option value="meeting">Meeting</option>
                  </select>
                  <select
                    aria-label="Interaction channel"
                    value={intChannel}
                    onChange={(e) => setIntChannel(e.target.value)}
                    className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 capitalize"
                  >
                    {ALLOWED_CHANNELS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Move status to"
                    value={intStatusId}
                    onChange={(e) => setIntStatusId(e.target.value)}
                    className="rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5"
                  >
                    <option value="">Keep current status</option>
                    {statuses.map((s) => (
                      <option key={s.id} value={s.id}>Move to: {s.label}</option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={2}
                  value={intBody}
                  onChange={(e) => setIntBody(e.target.value)}
                  placeholder="Paste message sent, reply received, or note…"
                  className="w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-foreground"
                />
                <button
                  type="submit"
                  disabled={logInteraction.isPending}
                  className="inline-flex items-center gap-1 rounded-lg bg-brand-cyan px-3.5 py-1.5 font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-50"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  {logInteraction.isPending ? "Recording…" : "Log Interaction"}
                </button>
              </form>
            </section>
          ) : null}

          {/* Timeline */}
          <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Timeline</h2>
            {timelineLoading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-12 animate-pulse rounded bg-slate-100" />
                ))}
              </div>
            ) : timeline && timeline.items.length > 0 ? (
              <ol className="space-y-3">
                {timeline.items.map((item) => (
                  <li
                    key={`${item.item_type}-${item.id}`}
                    className="rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)]/30 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2 text-[var(--text-secondary)]">
                      <span className="font-semibold text-foreground">
                        {item.item_type === "interaction"
                          ? `${item.actor_name ?? "Team"} · ${item.kind} (${item.channel})`
                          : item.event_type ?? "Activity"}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        {formatTimestamp(item.at)}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-foreground">
                      {item.item_type === "interaction"
                        ? item.body || "(No text recorded)"
                        : item.sentence}
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">No timeline entries yet.</p>
            )}

            {timeline?.next ? (
              <button
                type="button"
                onClick={() => setTimelineCursor(timeline.next)}
                className="text-xs font-semibold text-brand-cyan-deep hover:underline"
              >
                Load older entries →
              </button>
            ) : null}
          </section>
        </div>

        {/* Right column: Contacts, Follow-up, Tags, Sources, Merge */}
        <div className="space-y-5">
          {/* Contacts */}
          <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-3">
            <h2 className="text-sm font-semibold text-foreground">Contacts</h2>
            {lead.contacts.length > 0 ? (
              <ul className="space-y-2 text-xs">
                {lead.contacts.map((c) => (
                  <li
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 font-medium text-foreground">
                        {c.kind === "email" ? (
                          <Mail className="h-3.5 w-3.5 text-brand-cyan" aria-hidden="true" />
                        ) : (
                          <Phone className="h-3.5 w-3.5 text-brand-cyan" aria-hidden="true" />
                        )}
                        <span className="truncate">{c.value_raw}</span>
                      </p>
                      <p className="text-[11px] capitalize text-[var(--text-secondary)]">
                        {c.kind}
                        {c.is_primary ? " · Primary" : ""}
                        {c.is_generic ? " · Generic" : ""}
                      </p>
                    </div>
                    {canWrite ? (
                      <button
                        type="button"
                        aria-label={`Remove ${c.value_raw}`}
                        onClick={() => void deleteContact.mutateAsync(c.id)}
                        className="rounded p-1 text-[var(--text-secondary)] hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">No contacts yet.</p>
            )}

            {canWrite ? (
              <form onSubmit={handleAddContact} className="space-y-2 border-t border-[var(--border)] pt-3 text-xs">
                <div className="flex gap-1.5">
                  <select
                    aria-label="Contact kind"
                    value={contactKind}
                    onChange={(e) => setContactKind(e.target.value)}
                    className="rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 capitalize"
                  >
                    <option value="email">email</option>
                    <option value="phone">phone</option>
                    <option value="whatsapp">whatsapp</option>
                    <option value="instagram">instagram</option>
                    <option value="website">website</option>
                  </select>
                  <input
                    value={contactValue}
                    onChange={(e) => setContactValue(e.target.value)}
                    placeholder="Add email, phone, or handle…"
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!contactValue.trim() || addContact.isPending}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] px-3 py-1.5 font-semibold text-foreground hover:bg-brand-cyan/15 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Contact
                </button>
              </form>
            ) : null}
          </section>

          {/* Follow-up */}
          <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-3">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <CalendarClock className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
              Follow-up
            </h2>
            {lead.open_follow_up ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
                <p className="font-semibold text-amber-950">Due: {lead.open_follow_up.due_on}</p>
                {lead.open_follow_up.note ? (
                  <p className="mt-1 text-amber-900">{lead.open_follow_up.note}</p>
                ) : null}
                {canWrite ? (
                  <div className="mt-2.5 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void closeFollowUp.mutateAsync("done")}
                      className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800"
                    >
                      <Check className="h-3 w-3" /> Done
                    </button>
                    <button
                      type="button"
                      onClick={() => void closeFollowUp.mutateAsync("skipped")}
                      className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2.5 py-1 font-medium text-amber-900 hover:bg-amber-100"
                    >
                      <SkipForward className="h-3 w-3" aria-hidden="true" />
                      Skip
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">No open follow-up scheduled.</p>
            )}

            {canWrite ? (
              <form onSubmit={handleSetFollowUp} className="space-y-2 border-t border-[var(--border)] pt-3 text-xs">
                <input
                  type="date"
                  value={fuDate}
                  onChange={(e) => setFuDate(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border)] px-2.5 py-1.5"
                />
                <input
                  value={fuNote}
                  onChange={(e) => setFuNote(e.target.value)}
                  placeholder="Optional note (e.g. after few weeks)"
                  className="w-full rounded-lg border border-[var(--border)] px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  disabled={!fuDate || setFollowUp.isPending}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-3 font-semibold text-white transition hover:bg-brand-cyan-deep disabled:opacity-50"
                >
                  <CalendarPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {lead.open_follow_up ? "Reschedule Follow-up" : "Set Follow-up"}
                </button>
              </form>
            ) : null}
          </section>

          {/* Tags */}
          <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-3">
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Tag className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
              Tags
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {lead.tags.length > 0 ? (
                lead.tags.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-full bg-brand-cyan/10 px-2.5 py-0.5 text-xs font-medium text-brand-cyan-deep"
                  >
                    #{t}
                    {canWrite ? (
                      <button
                        type="button"
                        aria-label={`Remove tag ${t}`}
                        onClick={() => void removeTag.mutateAsync(t)}
                        className="rounded-full p-0.5 hover:bg-brand-cyan/20"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    ) : null}
                  </span>
                ))
              ) : (
                <span className="text-xs text-[var(--text-secondary)]">No tags</span>
              )}
            </div>
            {canWrite ? (
              <form onSubmit={handleAddTag} className="flex gap-1.5 text-xs">
                <input
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="Add tag…"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5"
                />
                <button
                  type="submit"
                  disabled={!newTag.trim() || addTag.isPending}
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] px-3 font-semibold text-foreground transition hover:bg-brand-cyan/15 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Add
                </button>
              </form>
            ) : null}
          </section>

          {/* Provenance (Sources) */}
          <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-2.5">
            <h2 className="text-sm font-semibold text-foreground">Source Provenance</h2>
            {lead.sources.length > 0 ? (
              <ul className="space-y-2 text-xs">
                {lead.sources.map((src) => (
                  <li key={src.id} className="rounded-lg bg-[var(--surface-secondary)]/50 p-2.5">
                    <p className="font-semibold text-foreground">{src.source_list_name}</p>
                    <p className="text-[var(--text-secondary)]">
                      {src.source_file}
                      {src.sheet ? ` · ${src.sheet}` : ""} · row {src.source_row}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">No provenance rows recorded.</p>
            )}
          </section>

          {/* Manual Merge */}
          {canWrite ? (
            <section className="rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs space-y-2.5">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <GitMerge className="h-4 w-4 text-brand-cyan" aria-hidden="true" />
                Merge Another Lead Here
              </h2>
              <div className="flex gap-1.5 text-xs">
                <input
                  type="number"
                  min={1}
                  value={mergeDropId}
                  onChange={(e) => setMergeDropId(e.target.value)}
                  placeholder="Lead ID to merge…"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--border)] px-2.5 py-1.5"
                />
                <button
                  type="button"
                  disabled={!mergeDropId || mergeLead.isPending}
                  onClick={() => void handleMerge(Number(mergeDropId))}
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] px-3 font-semibold text-foreground transition hover:bg-brand-cyan/15 disabled:opacity-50"
                >
                  <GitMerge className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Merge
                </button>
              </div>
            </section>
          ) : null}
        </div>
      </div>

      {/* Soft Delete Confirmation Modal */}
      {showDeleteModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="soft-delete-title"
        >
          <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-white p-6 shadow-xl space-y-4">
            <h2 id="soft-delete-title" className="text-base font-semibold text-foreground">
              Delete Lead &ldquo;{lead.display_name}&rdquo;?
            </h2>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              This will soft-delete the lead, free its contact points, and hide it from the register. You can immediately restore it using the <strong>Undo Delete</strong> toast notification.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteLead.isPending}
                onClick={() => setShowDeleteModal(false)}
                className="inline-flex h-9 items-center rounded-lg border border-[var(--border)] bg-white px-3.5 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteLead.isPending}
                onClick={() => void handleSoftDelete()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                {deleteLead.isPending ? "Deleting…" : "Delete Lead"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Admin Permanent Erase Modal */}
      {showEraseModal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="erase-title"
        >
          <div className="w-full max-w-md rounded-xl border border-red-200 bg-white p-6 shadow-xl">
            <h2 id="erase-title" className="text-base font-semibold text-red-800">
              Permanently Erase Lead #{lead.id}
            </h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              This removes the lead and scrubs personal data from the activity log permanently. Type{" "}
              <strong className="text-foreground">{lead.display_name}</strong> to confirm.
            </p>
            <form onSubmit={handleErase} className="mt-4 space-y-3">
              <input
                value={eraseConfirmName}
                onChange={(e) => setEraseConfirmName(e.target.value)}
                placeholder={lead.display_name}
                className="w-full rounded-lg border border-red-300 px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEraseModal(false)}
                  className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={eraseLead.isPending || !eraseConfirmName.trim()}
                  className="rounded-lg bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  {eraseLead.isPending ? "Erasing…" : "Permanently Erase"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
