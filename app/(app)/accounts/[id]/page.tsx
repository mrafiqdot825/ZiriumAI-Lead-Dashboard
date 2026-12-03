import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AccountPageView } from "@/components/leads/account-page-view";

async function AccountPageContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    notFound();
  }
  const accountId = Number(id);
  if (!Number.isSafeInteger(accountId) || accountId <= 0) {
    notFound();
  }
  return <AccountPageView accountId={accountId} />;
}

export default function AccountPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-[var(--text-secondary)]">Loading account…</div>}>
      <AccountPageContent params={params} />
    </Suspense>
  );
}
