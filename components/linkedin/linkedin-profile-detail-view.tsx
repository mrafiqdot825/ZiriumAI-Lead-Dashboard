"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  Copy,
  Edit3,
  ExternalLink,
  FileEdit,
  Upload,
  Users,
  X,
} from "lucide-react";
import { LinkedInIcon } from "@/components/icons/linkedin-icon";
import { RadialProgressRing } from "@/components/dashboard/dashboard-charts";
import { LeadRegisterView } from "@/components/leads/lead-register-view";
import { useToast } from "@/components/providers/toast-provider";
import { UnderlineTabs } from "@/components/ui";
import { UploadWizard } from "@/components/upload/upload-wizard";
import {
  useAdminUsers,
  useBootstrap,
  useDrafts,
  useFollowUps,
  useLinkedInProfile,
  usePatchFollowUp,
  useUpdateLinkedInProfile,
} from "@/lib/api/queries";

type AssetTab = "leads" | "upload" | "drafts" | "follow_ups";

export function LinkedInProfileDetailView({ profileId }: { profileId: number }) {
  const toast = useToast();
  const { data: bootstrap } = useBootstrap();
  const canManage =
    bootstrap?.user.role === "admin" || bootstrap?.user.role === "manager";

  const { data, isLoading, error } = useLinkedInProfile(profileId);
  const { data: adminUsersData } = useAdminUsers(canManage);
  const updateMutation = useUpdateLinkedInProfile(profileId);
  const draftsQ = useDrafts({ account: profileId, state: "open" });
  const followUpsQ = useFollowUps({ account: profileId });
  const patchFollowUp = usePatchFollowUp();

  const activeTeamUsers = (adminUsersData?.items ?? []).filter((u) => u.active);

  const [tab, setTab] = useState<AssetTab>("leads");
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editUrl, setEditUrl] = useState("");
  const [editHeadline, setEditHeadline] = useState("");
  const [editDaily, setEditDaily] = useState("");
  const [editWeekly, setEditWeekly] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editOwnerId, setEditOwnerId] = useState("");
  const [editMemberIds, setEditMemberIds] = useState<number[]>([]);

  const profile = data?.profile;

  function openEdit() {
    if (!profile) return;
    setEditName(profile.name);
    setEditUrl(profile.profile_url ?? "");
    setEditHeadline(profile.headline ?? "");
    setEditDaily(profile.daily_request_limit ? String(profile.daily_request_limit) : "");
    setEditWeekly(profile.weekly_request_limit ? String(profile.weekly_request_limit) : "");
    setEditNotes(profile.notes ?? "");
    setEditOwnerId(profile.owner_user_id ? String(profile.owner_user_id) : "");
    setEditMemberIds(profile.assigned_users.map((u) => u.id));
    setEditing(true);
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    try {
      await updateMutation.mutateAsync({
        name: editName.trim(),
        profile_url: editUrl.trim() || null,
        headline: editHeadline.trim() || null,
        daily_request_limit: /^\d+$/.test(editDaily) ? Number(editDaily) : null,
        weekly_request_limit: /^\d+$/.test(editWeekly) ? Number(editWeekly) : null,
        notes: editNotes.trim() || null,
        ...(canManage
          ? {
              owner_user_id: /^\d+$/.test(editOwnerId) ? Number(editOwnerId) : null,
              member_user_ids: editMemberIds,
            }
          : {}),
      });
      setEditing(false);
      toast.success("LinkedIn profile updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update profile.");
    }
  }

  if (isLoading) {
    return (
      <div className="w-full space-y-4">
        <div className="h-36 animate-pulse rounded-xl bg-[var(--surface)]" />
        <div className="h-64 animate-pulse rounded-xl bg-[var(--surface)]" />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="w-full rounded-xl border border-red-200 bg-[var(--surface)] p-6 text-sm text-red-700">
        <p className="font-semibold">{error?.message ?? "LinkedIn profile not found."}</p>
        <Link
          href="/accounts?platform=linkedin"
          className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-cyan-deep hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Accounts
        </Link>
      </div>
    );
  }

  const drafts = draftsQ.data?.items ?? [];
  const followUps = followUpsQ.data?.items ?? [];

  return (
    <div className="w-full space-y-5">
      <div>
        <Link
          href="/accounts?platform=linkedin"
          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-brand-cyan-deep"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          All Accounts
        </Link>
      </div>

      {/* Profile Header & Quota Summary */}
      <section className="flex flex-wrap items-center justify-between gap-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xs">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-cyan/10 text-brand-cyan-deep">
              <LinkedInIcon className="h-6 w-6" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-semibold text-foreground">
                {profile.name}
              </h1>
              {profile.headline ? (
                <p className="text-sm text-[var(--text-secondary)]">
                  {profile.headline}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {profile.profile_url ? (
              <a
                href={profile.profile_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-brand-cyan-deep hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                {profile.profile_url}
              </a>
            ) : null}
            {canManage ? (
              <button
                type="button"
                onClick={openEdit}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)]"
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                Edit &amp; Assign
              </button>
            ) : null}
          </div>

          {profile.assigned_users.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[var(--text-secondary)]">Assigned users:</span>
              {profile.assigned_users.map((u) => (
                <span
                  key={u.id}
                  className="rounded-full bg-brand-cyan/10 px-2.5 py-0.5 text-[11px] font-medium text-brand-cyan-deep"
                >
                  {u.name} ({u.role})
                </span>
              ))}
            </div>
          ) : null}

          {profile.notes ? (
            <p className="text-xs text-[var(--text-secondary)] whitespace-pre-wrap">
              {profile.notes}
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-6">
          <RadialProgressRing
            value={profile.daily_used}
            max={profile.daily_request_limit}
            label="Today"
            tone="cyan"
          />
          <RadialProgressRing
            value={profile.weekly_used}
            max={profile.weekly_request_limit}
            label="This Week"
            tone="blue"
          />
        </div>
      </section>

      {/* Account Workspace Tabs */}
      <UnderlineTabs
        ariaLabel="LinkedIn account workspace tabs"
        value={tab}
        onChange={setTab}
        options={[
          {
            value: "leads",
            label: "Leads",
            count: profile.leads_count,
            icon: <Users className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "upload",
            label: "Upload",
            icon: <Upload className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "drafts",
            label: "Drafts",
            count: drafts.length,
            icon: <FileEdit className="h-4 w-4" aria-hidden="true" />,
          },
          {
            value: "follow_ups",
            label: "Follow-ups",
            count: followUps.length,
            icon: <CalendarClock className="h-4 w-4" aria-hidden="true" />,
          },
        ]}
      />

      {/* Tab 1: Leads */}
      {tab === "leads" ? (
        <LeadRegisterView
          title={`${profile.name} — Assigned Leads`}
          subtitle="All leads linked to this LinkedIn outreach profile."
          lockedAccountId={profile.id}
        />
      ) : null}

      {/* Tab 2: Upload directly to this LinkedIn account */}
      {tab === "upload" ? (
        <UploadWizard
          lockedAccount={{
            id: profile.id,
            name: profile.name,
            platform: "linkedin",
          }}
        />
      ) : null}

      {/* Tab 2: Drafts */}
      {tab === "drafts" ? (
        drafts.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            No open drafts queued for {profile.name}. Generate drafts on the{" "}
            <Link href="/drafts" className="font-semibold text-brand-cyan-deep hover:underline">
              Draft Queue
            </Link>{" "}
            page.
          </div>
        ) : (
          <div className="space-y-3">
            {drafts.map((d) => (
              <div
                key={d.id}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <Link
                      href={`/leads/${d.lead_id}`}
                      className="text-sm font-semibold text-brand-cyan-deep hover:underline"
                    >
                      {d.lead_display_name}
                    </Link>
                    <span className="ml-2 text-[var(--text-secondary)]">
                      {d.company_name ?? "No company"} · Due {d.due_on}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(d.body);
                      toast.success("Draft copied to clipboard.");
                    }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-medium hover:bg-[var(--surface-secondary)]"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy
                  </button>
                </div>
                <p className="rounded-lg bg-[var(--surface-secondary)]/50 p-3 text-sm whitespace-pre-wrap text-foreground">
                  {d.body}
                </p>
              </div>
            ))}
          </div>
        )
      ) : null}

      {/* Tab 3: Follow-ups */}
      {tab === "follow_ups" ? (
        followUps.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
            No open follow-ups scheduled for {profile.name}.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
            {followUps.map((f) => (
              <div
                key={f.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div>
                  <Link
                    href={`/leads/${f.lead_id}`}
                    className="text-sm font-semibold text-brand-cyan-deep hover:underline"
                  >
                    {f.lead_display_name}
                  </Link>
                  <p className="text-[var(--text-secondary)]">
                    Due <strong>{f.due_on}</strong>
                    {f.note ? ` · ${f.note}` : ""}
                  </p>
                </div>
                {canManage ? (
                  <button
                    type="button"
                    disabled={patchFollowUp.isPending}
                    onClick={() => {
                      void patchFollowUp
                        .mutateAsync({ id: f.id, state: "done" })
                        .then(() => toast.success("Follow-up marked done."))
                        .catch((err) =>
                          toast.error(
                            err instanceof Error ? err.message : "Failed to update.",
                          ),
                        );
                    }}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Done
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )
      ) : null}

      {/* Edit Profile Modal */}
      {editing ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-linkedin-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-[var(--surface)] p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h2
                id="edit-linkedin-title"
                className="text-base font-semibold text-foreground"
              >
                Edit LinkedIn Profile
              </h2>
              <button
                type="button"
                onClick={() => setEditing(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-foreground">Name *</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-foreground">
                  LinkedIn Profile URL
                </label>
                <input
                  type="url"
                  value={editUrl}
                  onChange={(e) => setEditUrl(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block font-medium text-foreground">Headline</label>
                <input
                  type="text"
                  value={editHeadline}
                  onChange={(e) => setEditHeadline(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-foreground">
                    Daily Limit
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={editDaily}
                    onChange={(e) => setEditDaily(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium text-foreground">
                    Weekly Limit
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={editWeekly}
                    onChange={(e) => setEditWeekly(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                  />
                </div>
              </div>
              {canManage ? (
                <>
                  <div>
                    <label className="block font-medium text-foreground">
                      Primary Owner
                    </label>
                    <select
                      value={editOwnerId}
                      onChange={(e) => setEditOwnerId(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"
                    >
                      <option value="">None</option>
                      {activeTeamUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({u.role})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-foreground">
                      Assigned Team Members (Marketing / Manager / Admin)
                    </label>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {activeTeamUsers.map((u) => {
                        const selected = editMemberIds.includes(u.id);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() =>
                              setEditMemberIds((prev) =>
                                prev.includes(u.id)
                                  ? prev.filter((id) => id !== u.id)
                                  : [...prev, u.id],
                              )
                            }
                            className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition ${
                              selected
                                ? "bg-brand-cyan text-white"
                                : "border border-[var(--border)] bg-[var(--surface)] text-foreground hover:bg-[var(--surface-secondary)]"
                            }`}
                          >
                            {selected ? <Check className="h-3 w-3" /> : null}
                            {u.name} ({u.role})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : null}

              <div>
                <label className="block font-medium text-foreground">Notes</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] p-2.5 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="inline-flex h-9 items-center rounded-lg border border-[var(--border)] px-3.5 text-xs font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateMutation.isPending}
                  className="inline-flex h-9 items-center rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-50"
                >
                  {updateMutation.isPending ? "Saving…" : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
