"use client";

import Link from "next/link";
import { ArrowRight, CalendarClock, Inbox, ThumbsDown, Video } from "lucide-react";
import { useBootstrap, useBulkLeads, useLeads } from "@/lib/api/queries";

export function InboxView() {
  const { data: bootstrap } = useBootstrap();
  const canWrite = bootstrap?.user.role !== "marketing";

  const statuses = bootstrap?.statuses ?? [];
  const repliedStatus = statuses.find((s) => s.code === "replied");
  const meetingStatus = statuses.find((s) => s.code === "meeting_agreed");
  const notInterestedStatus = statuses.find((s) => s.code === "not_interested");

  const { data, isLoading, error } = useLeads({
    status: repliedStatus?.id,
    sort: "-last_activity_at",
    limit: 50,
  });

  const bulkAction = useBulkLeads();
  const todayPlus3 = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 3);
    return d.toISOString().slice(0, 10);
  })();

  return (
    <div className="w-full space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
          <Inbox className="h-6 w-6 text-brand-cyan" aria-hidden="true" />
          Inbox — Replies Waiting
        </h1>
        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
          Leads in Replied status awaiting a human decision (SRS FR-REP-1 / FR-REP-2).
        </p>
      </div>

      {error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-white p-5 text-sm text-red-700">
          {error.message}
        </div>
      ) : isLoading ? (
        <div className="h-40 animate-pulse rounded-xl bg-white" />
      ) : data && data.items.length > 0 ? (
        <div className="space-y-3">
          {data.items.map((lead) => (
            <div
              key={lead.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-white p-4 shadow-xs"
            >
              <div className="min-w-0">
                <Link
                  href={`/leads/${lead.id}`}
                  className="text-base font-semibold text-brand-cyan-deep hover:underline"
                >
                  {lead.display_name}
                </Link>
                <p className="text-xs text-[var(--text-secondary)]">
                  {lead.company_name ?? "No company"}
                  {lead.country_iso2 ? ` · ${lead.country_iso2}` : ""}
                  {lead.primary_email ? ` · ${lead.primary_email}` : ""}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {canWrite && meetingStatus ? (
                  <button
                    type="button"
                    disabled={bulkAction.isPending}
                    onClick={() =>
                      void bulkAction.mutateAsync({
                        lead_ids: [lead.id],
                        action: "set_channel_status",
                        channel: "linkedin",
                        status_id: meetingStatus.id,
                      })
                    }
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-3 font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-50"
                  >
                    <Video className="h-3.5 w-3.5" aria-hidden="true" />
                    Move to Meeting
                  </button>
                ) : null}

                {canWrite ? (
                  <button
                    type="button"
                    disabled={bulkAction.isPending}
                    onClick={() =>
                      void bulkAction.mutateAsync({
                        lead_ids: [lead.id],
                        action: "set_follow_up",
                        due_on: todayPlus3,
                        note: "Follow up on reply",
                      })
                    }
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3 font-medium text-foreground hover:bg-[var(--surface-secondary)] disabled:opacity-50"
                  >
                    <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                    Follow-up +3d
                  </button>
                ) : null}

                {canWrite && notInterestedStatus ? (
                  <button
                    type="button"
                    disabled={bulkAction.isPending}
                    onClick={() =>
                      void bulkAction.mutateAsync({
                        lead_ids: [lead.id],
                        action: "set_channel_status",
                        channel: "linkedin",
                        status_id: notInterestedStatus.id,
                      })
                    }
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-white px-3 font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                  >
                    <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" />
                    Not Interested
                  </button>
                ) : null}

                <Link
                  href={`/leads/${lead.id}`}
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] px-3 font-semibold text-foreground hover:bg-brand-cyan/15"
                >
                  Open
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-white p-8 text-center text-sm text-[var(--text-secondary)]">
          Inbox zero — no leads are currently waiting in Replied status.
        </div>
      )}
    </div>
  );
}
