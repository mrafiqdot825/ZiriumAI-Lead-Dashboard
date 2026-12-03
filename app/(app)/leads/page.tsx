import { Suspense } from "react";
import {
  LeadsWorkspaceView,
  type LeadsWorkspaceTab,
} from "@/components/leads/leads-workspace-view";
import { TableSkeleton } from "@/components/ui";

async function LeadsPageContent({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; add?: string }>;
}) {
  const sp = await searchParams;
  const initialTab: LeadsWorkspaceTab =
    sp.view === "review" || sp.view === "meetings" ? sp.view : "all";
  const viewId =
    sp.view && /^\d+$/.test(sp.view) ? Number(sp.view) : undefined;
  const initialAddOpen = sp.add === "1";

  return (
    <LeadsWorkspaceView
      initialTab={initialTab}
      initialViewId={viewId}
      initialAddOpen={initialAddOpen}
    />
  );
}

export default function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; add?: string }>;
}) {
  return (
    <Suspense fallback={<TableSkeleton rows={6} />}>
      <LeadsPageContent searchParams={searchParams} />
    </Suspense>
  );
}
