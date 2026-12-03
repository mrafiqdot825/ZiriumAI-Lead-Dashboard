import { Suspense } from "react";
import { InsightsView } from "@/components/insights/insights-view";
import { CardGridSkeleton } from "@/components/ui";

async function InsightsContent({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const tab =
    sp.tab === "reports" || sp.tab === "activity" ? sp.tab : "overview";
  return <InsightsView initialTab={tab} />;
}

export default function InsightsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  return (
    <Suspense fallback={<CardGridSkeleton count={3} />}>
      <InsightsContent searchParams={searchParams} />
    </Suspense>
  );
}
