"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Trophy, Video } from "lucide-react";
import { useBootstrap, useBulkLeads, useLeads } from "@/lib/api/queries";

const STAGE_CODES = [
  { code: "meeting_agreed", label: "Meeting Agreed" },
  { code: "meeting_done", label: "Meeting Done" },
  { code: "proposal_sent", label: "Proposal Sent" },
  { code: "won", label: "Won" },
] as const;

export function MeetingsView() {
  const { data: bootstrap } = useBootstrap();
  const canWrite = bootstrap?.user.role !== "marketing";
  const statuses = bootstrap?.statuses ?? [];

  const [activeCode, setActiveCode] = useState<string>("meeting_agreed");
  const activeStatus = statuses.find((s) => s.code === activeCode);
  const currentIdx = STAGE_CODES.findIndex((s) => s.code === activeCode);
  const nextStage =
    currentIdx >= 0 && currentIdx < STAGE_CODES.length - 1
      ? statuses.find((s) => s.code === STAGE_CODES[currentIdx + 1].code)
      : null;

  const { data, isLoading } = useLeads({
    status: activeStatus?.id,
    sort: "-last_activity_at",
    limit: 50,
  });
  const bulkAction = useBulkLeads();

  return (
    <div className="w-full space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-foreground">
          <Video className="h-6 w-6 text-brand-cyan" aria-hidden="true" />
          Meetings &amp; Post-Reply Pipeline
        </h1>
        <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
          Track leads from Meeting Agreed through Proposal Sent and Won.
        </p>
      </div>

      {/* Stage tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {STAGE_CODES.map((st) => {
          const active = activeCode === st.code;
          return (
            <button
              key={st.code}
              type="button"
              onClick={() => setActiveCode(st.code)}
              className={
                active
                  ? "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-4 text-xs font-semibold text-white shadow-xs"
                  : "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-medium text-foreground hover:bg-[var(--surface-secondary)]"
              }
            >
              {st.code === "won" ? <Trophy className="h-3.5 w-3.5" aria-hidden="true" /> : null}
              {st.label}
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <div className="h-40 animate-pulse rounded-xl bg-[var(--surface)]" />
      ) : data && data.items.length > 0 ? (
        <div className="space-y-3">
          {data.items.map((lead) => (
            <div
              key={lead.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xs"
            >
              <div>
                <Link
                  href={`/leads/${lead.id}`}
                  className="text-base font-semibold text-brand-cyan-deep hover:underline"
                >
                  {lead.display_name}
                </Link>
                <p className="text-xs text-[var(--text-secondary)]">
                  {lead.company_name ?? "No company"}
                  {lead.country_iso2 ? ` · ${lead.country_iso2}` : ""}
                  {lead.next_follow_up_on ? ` · Next follow-up: ${lead.next_follow_up_on}` : ""}
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs">
                {canWrite && nextStage ? (
                  <button
                    type="button"
                    disabled={bulkAction.isPending}
                    onClick={() =>
                      void bulkAction.mutateAsync({
                        lead_ids: [lead.id],
                        action: "set_channel_status",
                        channel: "linkedin",
                        status_id: nextStage.id,
                      })
                    }
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-cyan px-3 font-semibold text-white hover:bg-brand-cyan-deep disabled:opacity-50"
                  >
                    Advance to {nextStage.label}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}

                <Link
                  href={`/leads/${lead.id}`}
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface-secondary)] px-3 font-semibold text-foreground hover:bg-brand-cyan/15"
                >
                  Open
                </Link>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--text-secondary)]">
          No leads in {STAGE_CODES.find((s) => s.code === activeCode)?.label ?? activeCode} yet.
        </div>
      )}
    </div>
  );
}
