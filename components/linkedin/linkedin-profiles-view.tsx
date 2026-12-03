"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarClock,
  Check,
  ExternalLink,
  FileEdit,
  Inbox,
  Plus,
  Users,
  X,
} from "lucide-react";
import { LinkedInIcon } from "@/components/icons/linkedin-icon";
import { RadialProgressRing } from "@/components/dashboard/dashboard-charts";
import { useToast } from "@/components/providers/toast-provider";
import {
  useAdminUsers,
  useBootstrap,
  useCreateLinkedInProfile,
  useLinkedInProfiles,
} from "@/lib/api/queries";

export function LinkedInProfilesView() {
  const toast = useToast();
  const { data: bootstrap } = useBootstrap();
  const isAdmin = bootstrap?.user.role === "admin";
  const isMarketing = bootstrap?.user.role === "marketing";

  const { data, isLoading, error } = useLinkedInProfiles();
  const { data: adminUsersData } = useAdminUsers(isAdmin);
  const createMutation = useCreateLinkedInProfile();

  const activeTeamUsers = (adminUsersData?.items ?? []).filter((u) => u.active);

  const [showAddModal, setShowAddModal] = useState(false);
  const [name, setName] = useState("");
  const [profileUrl, setProfileUrl] = useState("");
  const [headline, setHeadline] = useState("");
  const [dailyLimit, setDailyLimit] = useState("25");
  const [weeklyLimit, setWeeklyLimit] = useState("100");
  const [notes, setNotes] = useState("");
  const [ownerUserId, setOwnerUserId] = useState("");
  const [memberUserIds, setMemberUserIds] = useState<number[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const profiles = data?.items ?? [];

  function toggleMember(uid: number) {
    setMemberUserIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    try {
      const res = await createMutation.mutateAsync({
        name: name.trim(),
        profile_url: profileUrl.trim() || null,
        headline: headline.trim() || null,
        daily_request_limit: /^\d+$/.test(dailyLimit) ? Number(dailyLimit) : null,
        weekly_request_limit: /^\d+$/.test(weeklyLimit) ? Number(weeklyLimit) : null,
        notes: notes.trim() || null,
        owner_user_id: /^\d+$/.test(ownerUserId) ? Number(ownerUserId) : null,
        member_user_ids: memberUserIds,
      });
      toast.success(`Added LinkedIn profile "${res.profile.name}".`, {
        title: "LinkedIn profile created",
      });
      setName("");
      setProfileUrl("");
      setHeadline("");
      setDailyLimit("25");
      setWeeklyLimit("100");
      setNotes("");
      setOwnerUserId("");
      setMemberUserIds([]);
      setShowAddModal(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to add LinkedIn profile.";
      setFormError(msg);
      toast.error(msg);
    }
  }

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
            <LinkedInIcon className="h-6 w-6 text-brand-cyan" aria-hidden="true" />
            LinkedIn Profiles
          </h1>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            {isMarketing
              ? "Showing LinkedIn profile(s) assigned to your account."
              : "Select any LinkedIn profile to view its assigned leads, drafts, follow-ups, and outreach quotas."}
          </p>
        </div>

        {isAdmin ? (
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setShowAddModal(true);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-cyan-deep"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add LinkedIn Profile
          </button>
        ) : null}
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          {error.message}
        </div>
      ) : isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-56 animate-pulse rounded-xl border border-[var(--border)] bg-white"
            />
          ))}
        </div>
      ) : profiles.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-white p-10 text-center">
          <LinkedInIcon
            className="mx-auto h-10 w-10 text-brand-cyan/60"
            aria-hidden="true"
          />
          <h2 className="mt-3 text-base font-semibold text-foreground">
            {isMarketing
              ? "No LinkedIn profile assigned to you yet"
              : "No LinkedIn profiles added yet"}
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {isMarketing
              ? "Ask an administrator to assign you to a LinkedIn account."
              : "Add your team's LinkedIn outreach profiles to manage their leads, drafts, follow-ups, and daily limits."}
          </p>
          {isAdmin ? (
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white hover:bg-brand-cyan-deep"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add First LinkedIn Profile
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {profiles.map((profile) => (
            <div
              key={profile.id}
              className="flex flex-col justify-between rounded-xl border border-[var(--border)] bg-white p-5 shadow-xs transition hover:border-brand-cyan/60 hover:shadow-sm"
            >
              <div className="space-y-4">
                {/* Profile header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-cyan/10 text-brand-cyan-deep">
                      <LinkedInIcon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <Link
                        href={`/linkedin/${profile.id}`}
                        className="block truncate text-base font-semibold text-foreground hover:text-brand-cyan-deep hover:underline"
                      >
                        {profile.name}
                      </Link>
                      {profile.headline ? (
                        <p className="truncate text-xs text-[var(--text-secondary)]">
                          {profile.headline}
                        </p>
                      ) : (
                        <p className="text-xs text-[var(--text-secondary)]">
                          LinkedIn Outreach Profile
                        </p>
                      )}
                    </div>
                  </div>

                  {profile.profile_url ? (
                    <a
                      href={profile.profile_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open LinkedIn profile"
                      aria-label={`Open ${profile.name} on LinkedIn`}
                      className="rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-secondary)] hover:border-brand-cyan hover:text-brand-cyan-deep"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  ) : null}
                </div>

                {/* Assigned team users */}
                {profile.assigned_users.length > 0 || profile.owner_name ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-[var(--text-secondary)]">Assigned:</span>
                    {profile.assigned_users.length > 0 ? (
                      profile.assigned_users.map((u) => (
                        <span
                          key={u.id}
                          className="rounded-full bg-brand-cyan/10 px-2 py-0.5 font-medium text-brand-cyan-deep"
                        >
                          {u.name}
                        </span>
                      ))
                    ) : profile.owner_name ? (
                      <span className="rounded-full bg-brand-cyan/10 px-2 py-0.5 font-medium text-brand-cyan-deep">
                        {profile.owner_name}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {/* Asset counts */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center justify-between rounded-lg bg-[var(--surface-secondary)]/60 px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <Users className="h-3.5 w-3.5 text-brand-cyan" />
                      Leads
                    </span>
                    <strong className="tabular-nums text-foreground">
                      {profile.leads_count.toLocaleString()}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[var(--surface-secondary)]/60 px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <Inbox className="h-3.5 w-3.5 text-amber-600" />
                      Replies
                    </span>
                    <strong className="tabular-nums text-foreground">
                      {profile.replies_count}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[var(--surface-secondary)]/60 px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <FileEdit className="h-3.5 w-3.5 text-sky-600" />
                      Drafts
                    </span>
                    <strong className="tabular-nums text-foreground">
                      {profile.drafts_count}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[var(--surface-secondary)]/60 px-3 py-2">
                    <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                      <CalendarClock className="h-3.5 w-3.5 text-amber-600" />
                      Follow-ups
                    </span>
                    <strong className="tabular-nums text-foreground">
                      {profile.follow_ups_due}
                    </strong>
                  </div>
                </div>

                {/* Quota Rings */}
                <div className="grid grid-cols-2 gap-2 border-t border-[var(--border)]/70 pt-3">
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
              </div>

              <Link
                href={`/linkedin/${profile.id}`}
                className="mt-4 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-brand-cyan/10 px-3 text-xs font-semibold text-brand-cyan-deep transition hover:bg-brand-cyan hover:text-white"
              >
                Open Profile Assets
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          ))}
        </div>
      )}

      {/* Add LinkedIn Profile Modal */}
      {showAddModal ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-linkedin-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h2
                id="add-linkedin-title"
                className="flex items-center gap-2 text-base font-semibold text-foreground"
              >
                <LinkedInIcon className="h-5 w-5 text-brand-cyan" aria-hidden="true" />
                Add LinkedIn Profile
              </h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-secondary)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {formError ? (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                {formError}
              </div>
            ) : null}

            <form onSubmit={handleCreate} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-foreground">
                  Profile Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Wahaj"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                />
              </div>

              <div>
                <label className="block font-medium text-foreground">
                  LinkedIn Profile URL
                </label>
                <input
                  type="url"
                  placeholder="https://www.linkedin.com/in/username"
                  value={profileUrl}
                  onChange={(e) => setProfileUrl(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                />
              </div>

              <div>
                <label className="block font-medium text-foreground">
                  Headline / Role
                </label>
                <input
                  type="text"
                  placeholder="e.g. Founder & BD Lead at Zirium"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-foreground">
                    Daily Request Limit
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={dailyLimit}
                    onChange={(e) => setDailyLimit(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block font-medium text-foreground">
                    Weekly Request Limit
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={weeklyLimit}
                    onChange={(e) => setWeeklyLimit(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] px-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-foreground">
                  Assign Primary Owner (Settings Users)
                </label>
                <select
                  value={ownerUserId}
                  onChange={(e) => setOwnerUserId(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-[var(--border)] bg-white px-3 text-sm"
                >
                  <option value="">Select a user from Settings…</option>
                  {activeTeamUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role}) — {u.email}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-foreground">
                  Assign Additional Users (Settings Users)
                </label>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {activeTeamUsers.length === 0 ? (
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      No active team users found in Settings.
                    </span>
                  ) : (
                    activeTeamUsers.map((u) => {
                      const selected = memberUserIds.includes(u.id);
                      return (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => toggleMember(u.id)}
                          className={`inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition ${
                            selected
                              ? "bg-brand-cyan text-white"
                              : "border border-[var(--border)] bg-white text-foreground hover:bg-[var(--surface-secondary)]"
                          }`}
                        >
                          {selected ? <Check className="h-3 w-3" /> : null}
                          {u.name}{" "}
                          <span className="opacity-75 capitalize">({u.role})</span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div>
                <label className="block font-medium text-foreground">Notes</label>
                <textarea
                  rows={2}
                  placeholder="Optional outreach notes or target regions…"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border)] p-2.5 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="inline-flex h-9 items-center rounded-lg border border-[var(--border)] px-3.5 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {createMutation.isPending ? "Saving…" : "Save Profile"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
