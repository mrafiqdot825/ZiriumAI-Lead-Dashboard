import { Suspense } from "react";
import { notFound } from "next/navigation";
import { LeadDetailView } from "@/components/leads/lead-detail-view";

async function LeadDetailContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    notFound();
  }
  const leadId = Number(id);
  if (!Number.isSafeInteger(leadId) || leadId <= 0) {
    notFound();
  }
  return <LeadDetailView leadId={leadId} />;
}

export default function LeadDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-[var(--text-secondary)]">Loading lead…</div>}>
      <LeadDetailContent params={params} />
    </Suspense>
  );
}
