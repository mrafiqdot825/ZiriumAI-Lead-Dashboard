"use client";

import { useState } from "react";
import { AlertTriangle, Users, Video } from "lucide-react";
import { LeadRegisterView } from "@/components/leads/lead-register-view";
import { MeetingsView } from "@/components/meetings/meetings-view";
import { NeedsReviewView } from "@/components/review/needs-review-view";
import { PageHeader, SegmentedTabs } from "@/components/ui";
import { useBootstrap, useSidebarCounts } from "@/lib/api/queries";

export type LeadsWorkspaceTab = "all" | "review" | "meetings";

export function LeadsWorkspaceView({
  initialTab = "all",
  initialViewId,
  initialAddOpen = false,
}: {
  initialTab?: LeadsWorkspaceTab;
  initialViewId?: number;
  initialAddOpen?: boolean;
}) {
  const [tab, setTab] = useState<LeadsWorkspaceTab>(initialTab);
  const { data: bootstrap } = useBootstrap();
  const { data: counts } = useSidebarCounts();

  const statuses = bootstrap?.statuses ?? [];
  const meetingsCount = statuses
    .filter((s) =>
      ["meeting_agreed", "meeting_done", "proposal_sent", "won"].includes(s.code),
    )
    .reduce((sum, s) => sum + (counts?.by_status[String(s.id)] ?? 0), 0);

  const reviewTotal =
    (counts?.open_duplicates ?? 0) + (counts?.needs_review_leads ?? 0);

  return (
    <div className="w-full space-y-5">
      <PageHeader
        title="Leads"
        description="Search, filter, and manage your lead register, possible duplicates, and meetings pipeline."
      />

      <SegmentedTabs
        ariaLabel="Leads views"
        value={tab}
        onChange={setTab}
        options={[
          {
            value: "all",
            label: "All",
            count: counts?.total_leads,
            icon: <Users className="h-3.5 w-3.5" aria-hidden="true" />,
          },
          {
            value: "review",
            label: "Possible duplicates",
            count: reviewTotal,
            icon: <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />,
          },
          {
            value: "meetings",
            label: "Meetings",
            count: meetingsCount,
            icon: <Video className="h-3.5 w-3.5" aria-hidden="true" />,
          },
        ]}
      />

      {tab === "all" ? (
        <LeadRegisterView
          title="Leads"
          hideHeader
          initialViewId={initialViewId}
          initialAddOpen={initialAddOpen}
        />
      ) : null}

      {tab === "review" ? <NeedsReviewView /> : null}
      {tab === "meetings" ? <MeetingsView /> : null}
    </div>
  );
}
