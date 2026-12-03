import { Suspense } from "react";
import { LeadRegisterView } from "@/components/leads/lead-register-view";

async function LeadsPageContent({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const sp = await searchParams;
  const viewId = sp.view && /^\d+$/.test(sp.view) ? Number(sp.view) : undefined;
  return (
    <LeadRegisterView
      title="Lead Register"
      subtitle="All active leads across accounts and source lists."
      initialViewId={viewId}
    />
  );
}

export default function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-[var(--text-secondary)]">Loading leads…</div>}>
      <LeadsPageContent searchParams={searchParams} />
    </Suspense>
  );
}
