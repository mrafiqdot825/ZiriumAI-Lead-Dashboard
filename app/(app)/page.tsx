import { Suspense } from "react";
import { TodayView, type TodayTab } from "@/components/today/today-view";
import { TableSkeleton } from "@/components/ui";

async function TodayPageContent({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const tab: TodayTab =
    sp.tab === "replies" || sp.tab === "follow-ups" || sp.tab === "drafts"
      ? sp.tab
      : "all";
  return <TodayView initialTab={tab} />;
}

export default function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  return (
    <Suspense fallback={<TableSkeleton rows={5} />}>
      <TodayPageContent searchParams={searchParams} />
    </Suspense>
  );
}
