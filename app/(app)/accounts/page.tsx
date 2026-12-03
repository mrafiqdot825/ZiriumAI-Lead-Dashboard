import { Suspense } from "react";
import {
  AccountsDirectoryView,
  type AccountPlatformTab,
} from "@/components/accounts/accounts-directory-view";
import { CardGridSkeleton } from "@/components/ui";

const VALID_PLATFORMS = new Set<AccountPlatformTab>([
  "all",
  "linkedin",
  "email",
  "whatsapp",
  "phone",
]);

async function AccountsPageContent({
  searchParams,
}: {
  searchParams: Promise<{ platform?: string }>;
}) {
  const sp = await searchParams;
  const raw = (sp.platform ?? "all").toLowerCase() as AccountPlatformTab;
  const initialPlatform: AccountPlatformTab = VALID_PLATFORMS.has(raw)
    ? raw
    : "all";
  return <AccountsDirectoryView initialPlatform={initialPlatform} />;
}

export default function AccountsPage({
  searchParams,
}: {
  searchParams: Promise<{ platform?: string }>;
}) {
  return (
    <Suspense fallback={<CardGridSkeleton count={6} />}>
      <AccountsPageContent searchParams={searchParams} />
    </Suspense>
  );
}
