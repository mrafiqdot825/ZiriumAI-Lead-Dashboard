import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ListPageView } from "@/components/leads/list-page-view";

async function SourceListPageContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    notFound();
  }
  const sourceListId = Number(id);
  if (!Number.isSafeInteger(sourceListId) || sourceListId <= 0) {
    notFound();
  }
  return <ListPageView sourceListId={sourceListId} />;
}

export default function SourceListPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-[var(--text-secondary)]">Loading source list…</div>}>
      <SourceListPageContent params={params} />
    </Suspense>
  );
}
