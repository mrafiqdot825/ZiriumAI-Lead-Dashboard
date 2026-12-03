import { Suspense } from "react";
import { notFound } from "next/navigation";
import { LinkedInProfileDetailView } from "@/components/linkedin/linkedin-profile-detail-view";

async function LinkedInProfileContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  const profileId = Number(id);
  if (!Number.isSafeInteger(profileId) || profileId <= 0) notFound();
  return <LinkedInProfileDetailView profileId={profileId} />;
}

export default function LinkedInProfileDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-[var(--text-secondary)]">
          Loading LinkedIn profile…
        </div>
      }
    >
      <LinkedInProfileContent params={params} />
    </Suspense>
  );
}
