"use client";

import { useBootstrap } from "@/lib/api/queries";
import { LeadRegisterView } from "./lead-register-view";

export function ListPageView({ sourceListId }: { sourceListId: number }) {
  const { data: bootstrap } = useBootstrap();
  const list = bootstrap?.source_lists.find((l) => l.id === sourceListId);

  return (
    <LeadRegisterView
      title={list ? list.name : `Source List #${sourceListId}`}
      subtitle={list?.kind ? `Source list (${list.kind})` : "Leads imported from this source list."}
      lockedSourceListId={sourceListId}
    />
  );
}
